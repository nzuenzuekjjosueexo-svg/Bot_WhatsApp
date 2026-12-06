/**
 * Bot WhatsApp — groupe de classe universitaire.
 *
 * Commandes :
 *   !garder [clé] [texte]  — enregistrer une info (admins uniquement)
 *   !oublier [clé]         — supprimer une info + fichier joint (admins uniquement)
 *   !info [clé]            — consulter une info (tout le monde)
 *   !index / !liste / !cles — index des clés (tout le monde)
 *   !anonyme [question]     — question anonyme au groupe (DM uniquement)
 *   !quiz [tag]            — lancer un quiz 60 s (tout le monde ; !quiz seul = catalogue)
 *   !setup                 — état de la configuration (admins uniquement)
 *   !groupeid              — ID du groupe pour .env (admins ; aliases: !idgroupe, !groupid)
 *   !admin                 — menu administrateur (admins uniquement)
 *   !aide                  — guide des commandes (tout le monde)
 *
 * Fonctionnalités :
 *   - Auth persistante (LocalAuth)
 *   - Détection automatique des mots-clés d'évaluation
 *   - Anti-spam (5 s par utilisateur)
 *   - Délai anti-ban aléatoire (1 à 2,5 s)
 *   - Synthèse hebdomadaire automatique (dimanche 19h)
 *   - Rappels d'échéances J-3 / J-1 (cron quotidien 19h, dates JJ/MM détectées)
 *   - Mode Quiz : clés quiz_* (question ;; réponse), session 60 s par chat
 *   - Pièces jointes PDF/images via !garder / !info (Supabase Storage, repli base64)
 *   - OCR Tesseract sur images (!garder + photo)
 *   - Résumé Gemini après reconnexion ([SYNCHRONISATION IA])
 *   - Reprise après coupure réseau (analyse des messages manqués)
 *   - Mode silencieux (Brook) : erreurs en DM en groupe, modération éphémère 7s
 *   - Catch-up réseau : rapport privé admin, smart tagging, filtres pertinence
 */

const { Client, LocalAuth, MessageMedia } = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const QRCode = require("qrcode");
const fs = require("fs");
const cron = require("node-cron");
const {
  supabase,
  ADMIN_PHONES,
  CLASS_GROUP_ID,
  CRON_TIMEZONE,
  MAX_MEDIA_BYTES,
  EVALUATION_KEYWORDS,
  COOLDOWN_MS,
  BROOK_MODE,
  RESPONSE_DELAY_MIN_MS,
  RESPONSE_DELAY_MAX_MS,
  INFOS_TABLE,
  MEDIA_BUCKET,
  LLM_ENABLED,
  LLM_PROVIDER,
  OLLAMA_MODEL,
  BRAIN_GROUP_TRIGGER,
  BRAIN_DM_ALWAYS,
  PHANTOM_STRESS_THRESHOLD,
  RELAY_ADMIN_NUMBER,
  CORTEX_TAGS,
  checkMediaColumns,
  checkStorageColumns,
  checkScopeColumns,
  ensureMediaBucket,
  resolveAuthorDisplay,
  containsBadWord,
  sanitizeIlikePattern,
} = require("./config");
const messages = require("./messages");
const { printSetupBanner, logDetectedGroupId } = require("./setup");
const {
  markGroupMessageProcessed,
  markDisconnected,
  runCatchUp,
} = require("./catchup");
const { runGeminiReconnectionSummary } = require("./gemini-sync");
const { findUpcomingDeadlines } = require("./reminders");
const {
  QUIZ_PREFIX,
  QUIZ_DURATION_MS,
  isQuizKey,
  quizTagFromKey,
  quizKeyFromTag,
  parseQuizContent,
  isCorrectAnswer,
} = require("./quiz");
const {
  extractTextFromImageBase64,
  resolveImageMediaForOcr,
} = require("./ocr");
const { incrementerStat, setActiveGroups, trackBotMessageSent } = require("./stats");

// --- Modules BROOK v3 ------------------------------------------------------
const brain = require("./modules/brain");
const cortex = require("./modules/cortex");
const phantom = require("./modules/phantom");
const mood = require("./modules/mood");
const db = require("./modules/db");
const { extraireDate } = require("./utils/dateParser");
const { isAdmin, isOwner, normaliserNumero } = require("./utils/auth");
const {
  extractTextFromBuffer,
  detectType,
} = require("./utils/documentParser");

function trackCommandSuccess() {
  incrementerStat("total_commands").catch(() => {});
}

const COOLDOWN_COMMANDS = new Set([
  "!garder",
  "!oublier",
  "!supprimer",
  "!mes-infos",
  "!info",
  "!index",
  "!liste",
  "!cles",
  "!anonyme",
  "!quiz",
  "!ask",
  "!cours",
  "!vibe",
  "!humeur",
  "!setup",
  "!admin",
  "!aide",
  "!groupeid",
  "!idgroupe",
  "!groupid",
]);

const loggedGroupIds = new Set();
let clientReady = false;

/** Charge version.json (semver + build) — pas incrémenté au redémarrage. */
function loadBotVersion() {
  try {
    const raw = fs.readFileSync("./version.json", "utf8");
    const data = JSON.parse(raw);
    return {
      version: data.version || "0.0.0",
      build: data.build || 0,
    };
  } catch {
    return { version: "0.0.0", build: 0 };
  }
}

const botVersion = loadBotVersion();

function formatVersionLabel() {
  return `${botVersion.version} (build ${botVersion.build})`;
}

function formatLatencyLabel() {
  return `${RESPONSE_DELAY_MIN_MS}–${RESPONSE_DELAY_MAX_MS} ms (anti-ban)`;
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

/** Extrait le numéro de téléphone normalisé depuis un contact WhatsApp. */
function normalizePhone(contactId) {
  if (!contactId) return "";
  return contactId.replace(/@c\.us$|@g\.us$|@lid$/, "").replace(/\D/g, "");
}

/**
 * Résout le vrai numéro d'un auteur (groupes WhatsApp = souvent @lid, pas le numéro).
 */
async function resolveUserPhone(message) {
  let rawId;
  try {
    const chat = await message.getChat();
    rawId = chat.isGroup ? message.author || message.from : message.from;
  } catch {
    rawId =
      message.from?.endsWith("@c.us") && !message.from?.endsWith("@g.us")
        ? message.from
        : message.author || message.from;
  }
  if (!rawId) return "";

  try {
    const [mapping] = await message.client.getContactLidAndPhone([rawId]);
    if (mapping?.pn) {
      return normalizePhone(mapping.pn);
    }
  } catch (err) {
    console.warn("[resolveUserPhone] LID/PN:", err.message);
  }

  try {
    const contact = await message.getContact();
    if (contact?.number) {
      return String(contact.number).replace(/\D/g, "");
    }
    if (contact?.id?.user) {
      return normalizePhone(contact.id.user);
    }
  } catch (err) {
    console.warn("[resolveUserPhone] contact:", err.message);
  }

  return normalizePhone(rawId);
}

/** Conversation privée (DM) — pas un groupe. */
async function isPrivateChat(message) {
  try {
    const chat = await message.getChat();
    return chat.isGroup === false;
  } catch {
    return message.from.endsWith("@c.us") && !message.from.endsWith("@g.us");
  }
}

/** Vérifie si l'utilisateur peut utiliser !garder. */
function canUseGarder(phone) {
  return ADMIN_PHONES.includes(phone);
}

/** Vérifie si un numéro normalisé est membre du groupe CLASS_GROUP_ID. */
async function isUserInClassGroup(client, userPhone) {
  if (!userPhone || !CLASS_GROUP_ID) return false;

  const groupChat = await client.getChatById(CLASS_GROUP_ID);
  if (!groupChat?.isGroup) return false;

  const participants = groupChat.participants || [];

  for (const participant of participants) {
    const id = participant.id;
    const serialized =
      typeof id === "string" ? id : id?._serialized || id?.user || "";
    const directPhone = normalizePhone(serialized);
    if (directPhone && directPhone === userPhone) return true;
  }

  const lidIds = participants
    .map((p) => {
      const id = p.id;
      const serialized = typeof id === "string" ? id : id?._serialized;
      return serialized && serialized.endsWith("@lid") ? serialized : null;
    })
    .filter(Boolean);

  if (lidIds.length === 0) return false;

  try {
    const mappings = await client.getContactLidAndPhone(lidIds);
    for (const mapping of mappings || []) {
      if (mapping?.pn && normalizePhone(mapping.pn) === userPhone) return true;
    }
  } catch (err) {
    console.warn("[!anonyme] Résolution LID participants :", err.message);
  }

  return false;
}

/** Délai aléatoire anti-ban (simule une frappe humaine). */
function randomResponseDelay() {
  const range = RESPONSE_DELAY_MAX_MS - RESPONSE_DELAY_MIN_MS;
  return RESPONSE_DELAY_MIN_MS + Math.floor(Math.random() * (range + 1));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Délai avant auto-suppression d'un avertissement de modération en groupe. */
const EPHEMERAL_DELETE_MS = 7000;

function isGroupChat(message) {
  return message.from.endsWith("@g.us");
}

/** Résout l'identifiant DM (@c.us) de l'auteur d'un message de groupe. */
async function getDmChatId(message) {
  const rawId = message.author || message.from;
  if (!rawId) return null;

  try {
    const [mapping] = await message.client.getContactLidAndPhone([rawId]);
    if (mapping?.pn) return mapping.pn;
  } catch (err) {
    console.warn("[silent] LID/PN pour DM :", err.message);
  }

  const phone = await resolveUserPhone(message);
  return phone ? `${phone}@c.us` : null;
}

/** Supprime un message bot en groupe pour tout le monde après un délai. */
function scheduleEphemeralDelete(sentMessage, delayMs = EPHEMERAL_DELETE_MS) {
  if (!sentMessage) return;
  setTimeout(() => {
    sentMessage.delete(true).catch((err) => {
      console.warn("[ephemeral] Suppression impossible :", err.message);
    });
  }, delayMs);
}

/**
 * Applique BROOK_MODE : en groupe, private/ephemeral deviennent public si mode désactivé (debug).
 * @param {"public"|"private"|"ephemeral"} visibility
 */
function resolveBrookVisibility(message, visibility) {
  if (BROOK_MODE || !isGroupChat(message)) return visibility;
  if (visibility === "private" || visibility === "ephemeral") return "public";
  return visibility;
}

/**
 * Envoie une réponse après délai anti-ban (Mode silencieux Brook).
 * @param {"public"|"private"|"ephemeral"} visibility
 *   - public : réponse dans le fil (infos académiques : !info, !index…)
 *   - private : en groupe → DM à l'auteur ; en DM → réponse normale
 *   - ephemeral : en groupe → réponse puis auto-suppression 7s (modération)
 */
async function replyWithDelay(message, text, visibility = "public") {
  visibility = resolveBrookVisibility(message, visibility);
  const formatted = messages.formaterPourWhatsApp(text);
  await sleep(randomResponseDelay());

  if (visibility === "private" && isGroupChat(message)) {
    const dmId = await getDmChatId(message);
    if (dmId) {
      await message.client.sendMessage(dmId, formatted);
      trackBotMessageSent();
      return;
    }
    console.warn("[silent] DM impossible — repli éphémère en groupe");
    visibility = "ephemeral";
  }

  if (visibility === "ephemeral" && isGroupChat(message)) {
    const sent = await message.reply(formatted);
    trackBotMessageSent();
    scheduleEphemeralDelete(sent);
    return;
  }

  await message.reply(formatted);
  trackBotMessageSent();
}

/** Envoie un média après le délai anti-ban. */
async function replyWithDelayMedia(message, media, options = {}) {
  await sleep(randomResponseDelay());
  const opts = { ...options };
  if (opts.caption) opts.caption = messages.formaterPourWhatsApp(opts.caption);
  await message.reply(media, undefined, opts);
  trackBotMessageSent();
}

/** Envoi direct WhatsApp (cron, anonyme…) avec tracking messages envoyés. */
async function sendBotMessage(client, chatId, text) {
  await client.sendMessage(chatId, messages.formaterPourWhatsApp(text));
  trackBotMessageSent();
}

/** Normalise une clé (minuscules, sans espaces superflus). */
function normalizeKey(key) {
  return key.trim().toLowerCase();
}

function logGroupIdOnce(groupId) {
  if (loggedGroupIds.has(groupId)) return;
  loggedGroupIds.add(groupId);
  logDetectedGroupId(
    { CLASS_GROUP_ID, CRON_TIMEZONE, ADMIN_PHONES },
    groupId
  );
}

// ---------------------------------------------------------------------------
// Anti-spam
// ---------------------------------------------------------------------------

const lastCommandAt = new Map();

/** Purge des cooldowns expirés toutes les 10 min (évite la fuite mémoire). */
const COOLDOWN_CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

setInterval(() => {
  const now = Date.now();
  let removed = 0;
  for (const [phone, timestamp] of lastCommandAt) {
    if (now - timestamp >= COOLDOWN_MS) {
      lastCommandAt.delete(phone);
      removed += 1;
    }
  }
  if (removed > 0) {
    console.log(`[anti-spam] Purge cooldowns : ${removed} entrée(s) supprimée(s).`);
  }
}, COOLDOWN_CLEANUP_INTERVAL_MS).unref();

function isOnCooldown(userPhone) {
  const last = lastCommandAt.get(userPhone);
  if (!last) return false;
  return Date.now() - last < COOLDOWN_MS;
}

function markCommand(userPhone) {
  lastCommandAt.set(userPhone, Date.now());
}

// ---------------------------------------------------------------------------
// Médias
// ---------------------------------------------------------------------------

async function downloadMessageMedia(message) {
  let target = message;

  if (!message.hasMedia && message.hasQuotedMsg) {
    try {
      const quoted = await message.getQuotedMessage();
      if (quoted?.hasMedia) target = quoted;
    } catch (err) {
      console.warn("[media] Lecture message cité :", err.message);
    }
  }

  if (!target?.hasMedia) return null;

  try {
    const media = await target.downloadMedia();
    if (!media?.data) return null;

    const rawSize = Buffer.from(media.data, "base64").length;
    if (rawSize > MAX_MEDIA_BYTES) {
      return { error: "too_large" };
    }

    return {
      mime: media.mimetype,
      base64: media.data,
      filename: media.filename || null,
    };
  } catch (err) {
    console.error("[media] Téléchargement échoué :", err.message);
    return { error: "download" };
  }
}

async function getIndexedCount() {
  const { count, error } = await supabase
    .from(INFOS_TABLE)
    .select("*", { count: "exact", head: true });

  if (error) {
    console.warn("[stats] Comptage index :", error.message);
    return 0;
  }
  return count ?? 0;
}

/** Extension de fichier dérivée du type MIME (PDF / PNG / JPEG). */
function mediaExtensionFromMime(mime) {
  if (!mime) return "";
  if (mime.includes("pdf")) return ".pdf";
  if (mime.includes("png")) return ".png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return ".jpg";
  return "";
}

/** Nom de fichier sûr dérivé d'une clé. */
function sanitizeMediaFilename(key) {
  return key.replace(/[^a-z0-9_-]/gi, "_");
}

/** Chemin du fichier dans le bucket class-media (ex: math_tp.pdf). */
function storagePathForKey(key, mime) {
  return `${sanitizeMediaFilename(key)}${mediaExtensionFromMime(mime)}`;
}

/** Upload un média dans Supabase Storage. Retourne le chemin, ou null si échec. */
async function uploadMediaToStorage(key, base64, mime) {
  const bucketOk = await ensureMediaBucket();
  if (!bucketOk) return null;

  const path = storagePathForKey(key, mime);
  const buffer = Buffer.from(base64, "base64");

  const { error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .upload(path, buffer, { contentType: mime, upsert: true });

  if (error) {
    console.error("[storage] Upload échoué :", error.message);
    return null;
  }
  return path;
}

/** Télécharge un média depuis Supabase Storage. Retourne le base64, ou null. */
async function downloadMediaFromStorage(path) {
  const { data: blob, error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .download(path);

  if (error || !blob) {
    console.error(
      "[storage] Téléchargement échoué :",
      error?.message || "blob vide"
    );
    return null;
  }
  return Buffer.from(await blob.arrayBuffer()).toString("base64");
}

/**
 * Renseigne les champs média du payload !garder :
 * Storage (media_path) en priorité, base64 en repli si la migration manque.
 * Retourne false si aucun mode de stockage média n'est disponible.
 */
async function applyMediaToPayload(payload, key, base64, mime) {
  const storageOk = await checkStorageColumns();
  const mediaOk = await checkMediaColumns();

  if (storageOk) {
    const path = await uploadMediaToStorage(key, base64, mime);
    if (path) {
      payload.media_mime = mime;
      payload.media_path = path;
      if (mediaOk) {
        // Purge l'ancien base64 lors d'une mise à jour — Storage fait foi.
        payload.media_base64 = null;
      }
      return true;
    }
  }

  if (mediaOk) {
    payload.media_mime = mime;
    payload.media_base64 = base64;
    return true;
  }

  return false;
}

async function deliverInfoResult(message, row, key, { approximate = false } = {}) {
  // Clé quiz_* : ne JAMAIS révéler la réponse via !info — question seule.
  if (isQuizKey(key)) {
    const { question } = parseQuizContent(row.contenu);
    await replyWithDelay(
      message,
      messages.infoQuizMasked(key, question, { approximate })
    );
    return;
  }

  if (row.media_mime && row.media_path) {
    const base64 = await downloadMediaFromStorage(row.media_path);
    if (base64) {
      const media = buildMessageMedia(row, base64);
      const caption = messages.infoMediaCaption(key, row.contenu, { approximate });
      await replyWithDelayMedia(message, media, { caption });
      return;
    }
    console.warn(`[!info] Média Storage indisponible pour ${key} — repli texte/base64.`);
  }

  if (row.media_mime && row.media_base64) {
    const media = buildMessageMedia(row);
    const caption = messages.infoMediaCaption(key, row.contenu, { approximate });
    await replyWithDelayMedia(message, media, { caption });
    return;
  }

  await replyWithDelay(
    message,
    messages.infoFound(key, row.contenu, { approximate })
  );
}

async function searchFuzzyKeys(key) {
  const pattern = sanitizeIlikePattern(key);
  const { data, error } = await supabase
    .from(INFOS_TABLE)
    .select("cle")
    .ilike("cle", `%${pattern}%`)
    .order("cle")
    .limit(10);

  if (error) {
    console.error("[!info] Recherche floue :", error.message);
    return null;
  }
  return data?.map((row) => row.cle) || [];
}

function buildMessageMedia(row, base64 = row.media_base64) {
  const filename = sanitizeMediaFilename(row.cle);
  const ext = mediaExtensionFromMime(row.media_mime);
  return new MessageMedia(row.media_mime, base64, `${filename}${ext}`);
}

// ---------------------------------------------------------------------------
// Commandes Supabase
// ---------------------------------------------------------------------------

/** Clé valide : alphanumérique + tiret/underscore, 1 à 40 caractères. */
const KEY_REGEX = /^[a-zA-Z0-9_-]{1,40}$/;

/**
 * Enregistre/MAJ une ressource avec scoping v3 (is_public / created_by).
 * Insert : pose created_by + is_public. Update : préserve le propriétaire.
 */
async function persistInfo(key, payload, { existing, scopeOk, isPublicNew, userPhone }) {
  if (existing) {
    return supabase.from(INFOS_TABLE).update(payload).eq("cle", key);
  }
  const insertPayload = { cle: key, ...payload, created_by: userPhone };
  if (scopeOk) insertPayload.is_public = isPublicNew;
  return supabase.from(INFOS_TABLE).insert(insertPayload);
}

async function handleGarder(message, userPhone, args) {
  if (args.length < 1 && !message.hasMedia && !message.hasQuotedMsg) {
    await replyWithDelay(message, messages.garderSyntaxError(), "private");
    return;
  }

  const key = normalizeKey(args[0] || "");
  if (!KEY_REGEX.test(key)) {
    await replyWithDelay(
      message,
      messages.erreurCarte("Clé invalide. Utilise lettres, chiffres, `-` ou `_` (max 40)."),
      "private"
    );
    return;
  }

  const scopeOk = await checkScopeColumns();
  const admin = isAdmin(userPhone);

  // Sans migration v3, on conserve l'ancienne règle : !garder réservé aux admins.
  if (!scopeOk && !canUseGarder(userPhone)) {
    console.log(
      `[!garder] Refusé (legacy) — numéro détecté: ${userPhone || "(inconnu)"}`
    );
    await replyWithDelay(message, messages.garderAccessDenied(), "private");
    return;
  }

  // Récupère l'existant pour le contrôle de propriété.
  const selectExisting = scopeOk ? "id, is_public, created_by" : "id";
  const { data: existing } = await supabase
    .from(INFOS_TABLE)
    .select(selectExisting)
    .eq("cle", key)
    .maybeSingle();

  // Contrôle d'autorisation sur une clé existante (Section 5.1).
  if (existing && scopeOk) {
    if (existing.is_public && !admin) {
      await replyWithDelay(message, messages.accesProtege(true), "private");
      return;
    }
    if (!existing.is_public && !isOwner(userPhone, existing.created_by) && !admin) {
      await replyWithDelay(message, messages.accesProtege(false), "private");
      return;
    }
  }

  const isPublicFinal = existing && scopeOk ? !!existing.is_public : admin;

  let content = args.slice(1).join(" ").trim();
  const captionText = content;

  // --- Branche OCR (image jointe / citée) --------------------------------
  const imageForOcr = await resolveImageMediaForOcr(message);
  if (imageForOcr) {
    await replyWithDelay(message, messages.garderOcrProcessing(), "public");

    let ocrText;
    try {
      ocrText = await extractTextFromImageBase64(imageForOcr.data, imageForOcr.mimetype);
    } catch (err) {
      console.error("[!garder] OCR :", err.message);
      await replyWithDelay(message, messages.garderOcrFailed(), "private");
      return;
    }

    if (!ocrText) {
      await replyWithDelay(message, messages.garderOcrEmpty(), "private");
      return;
    }

    content = captionText
      ? `${captionText}\n\n--- Texte extrait (OCR) ---\n${ocrText}`
      : ocrText;

    const payload = {
      contenu: content,
      updated_by: userPhone,
      updated_at: new Date().toISOString(),
    };
    await applyMediaToPayload(payload, key, imageForOcr.data, imageForOcr.mimetype);

    const { error } = await persistInfo(key, payload, {
      existing,
      scopeOk,
      isPublicNew: admin,
      userPhone,
    });

    if (error) {
      console.error("[!garder] OCR — Erreur Supabase :", error.message);
      await replyWithDelay(message, messages.garderSupabaseError(), "private");
      return;
    }

    await replyWithDelay(
      message,
      messages.garderCarte({ cle: key, isPublic: isPublicFinal, fileName: "image (texte extrait par OCR)" }),
      "public"
    );
    incrementerStat("media_saved").catch(() => {});
    trackCommandSuccess();
    return;
  }

  // --- Branche média / texte ---------------------------------------------
  const downloaded = await downloadMessageMedia(message);

  if (downloaded?.error === "too_large") {
    await replyWithDelay(message, messages.garderMediaTooLarge(), "private");
    return;
  }
  if (downloaded?.error === "download") {
    await replyWithDelay(message, messages.garderMediaDownloadError(), "private");
    return;
  }

  if (!content && downloaded) content = key;

  // Extraction texte : PDF, Word, Excel, PPT, fichiers texte (!garder + pièce jointe).
  if (downloaded) {
    const docType = detectType(downloaded.mime, downloaded.filename);
    if (docType && docType !== "image") {
      try {
        await replyWithDelay(message, messages.garderOcrProcessing(), "public");
        const { text: docText, label } = await extractTextFromBuffer(
          Buffer.from(downloaded.base64, "base64"),
          downloaded.mime,
          downloaded.filename
        );
        if (docText) {
          content = captionText
            ? `${captionText}\n\n--- Texte extrait (${label}) ---\n${docText}`
            : docText;
        }
      } catch (err) {
        console.warn("[!garder] Extraction document :", err.message);
      }
    }
  }

  if (!content && !downloaded) {
    await replyWithDelay(message, messages.garderEmptyContent(), "private");
    return;
  }

  const payload = {
    contenu: content,
    updated_by: userPhone,
    updated_at: new Date().toISOString(),
  };

  let fileName = null;
  if (downloaded) {
    const mediaStored = await applyMediaToPayload(payload, key, downloaded.base64, downloaded.mime);
    if (!mediaStored) {
      await replyWithDelay(message, messages.garderMediaSchemaMissing(), "private");
      return;
    }
    fileName = downloaded.filename || `${key}${mediaExtensionFromMime(downloaded.mime)}`;
  }

  const { error } = await persistInfo(key, payload, {
    existing,
    scopeOk,
    isPublicNew: admin,
    userPhone,
  });

  if (error) {
    console.error("[!garder] Erreur Supabase :", error.message);
    await replyWithDelay(message, messages.garderSupabaseError(), "private");
    return;
  }

  await replyWithDelay(
    message,
    messages.garderCarte({ cle: key, isPublic: isPublicFinal, fileName })
  );
  if (downloaded) incrementerStat("media_saved").catch(() => {});
  trackCommandSuccess();
}

/** !supprimer [clé] — suppression par propriétaire ou admin (Section 5.4). */
async function handleSupprimer(message, userPhone, args) {
  if (args.length < 1) {
    await replyWithDelay(
      message,
      messages.erreurCarte("Usage : `!supprimer [clé]`"),
      "private"
    );
    return;
  }

  const key = normalizeKey(args[0]);
  const scopeOk = await checkScopeColumns();
  const storageOk = await checkStorageColumns();
  const fields = ["id", "cle"];
  if (scopeOk) fields.push("created_by", "is_public");
  if (storageOk) fields.push("media_path", "storage_path");

  const { data: row, error } = await supabase
    .from(INFOS_TABLE)
    .select(fields.join(", "))
    .eq("cle", key)
    .maybeSingle();

  if (error) {
    console.error("[!supprimer] Erreur Supabase :", error.message);
    await replyWithDelay(message, messages.erreurCarte("Base inaccessible."), "private");
    return;
  }

  if (!row) {
    await replyWithDelay(
      message,
      messages.erreurCarte(`Clé \`${key}\` introuvable.`),
      "private"
    );
    return;
  }

  const autorise = isAdmin(userPhone) || isOwner(userPhone, row.created_by);
  if (!autorise) {
    await replyWithDelay(message, messages.accesProtege(!!row.is_public), "private");
    return;
  }

  const { error: delError } = await supabase.from(INFOS_TABLE).delete().eq("cle", key);
  if (delError) {
    console.error("[!supprimer] Suppression :", delError.message);
    await replyWithDelay(message, messages.erreurCarte("Suppression impossible."), "private");
    return;
  }

  // Nettoyage des fichiers liés (Storage v1 et v3).
  for (const path of [row.media_path, row.storage_path]) {
    if (!path) continue;
    await supabase.storage.from(MEDIA_BUCKET).remove([path]).catch(() => {});
  }

  await replyWithDelay(message, messages.supprimerCarte(key));
  trackCommandSuccess();
}

/** !mes-infos — liste les clés appartenant à l'utilisateur (Section 5.3). */
async function handleMesInfos(message, userPhone) {
  const scopeOk = await checkScopeColumns();
  if (!scopeOk) {
    await replyWithDelay(
      message,
      messages.erreurCarte("Fonction indisponible : migration_v3.sql non exécutée."),
      "private"
    );
    return;
  }

  let rows;
  try {
    rows = await db.getMesInfos(userPhone);
  } catch (err) {
    console.error("[!mes-infos] :", err.message);
    await replyWithDelay(message, messages.erreurCarte("Base inaccessible."), "private");
    return;
  }

  await replyWithDelay(message, messages.mesInfosCarte(rows), "private");
  trackCommandSuccess();
}

async function handleOublier(message, userPhone, args) {
  if (!canUseGarder(userPhone)) {
    console.log(
      `[!oublier] Refusé — numéro détecté: ${userPhone || "(inconnu)"} | brut: ${message.author || message.from}`
    );
    await replyWithDelay(message, messages.oublierAccessDenied(), "private");
    return;
  }

  if (args.length < 1) {
    await replyWithDelay(message, messages.oublierSyntaxError(), "private");
    return;
  }

  const key = normalizeKey(args[0]);
  const storageOk = await checkStorageColumns();
  const selectFields = storageOk ? "id, cle, media_path" : "id, cle";

  const { data: row, error } = await supabase
    .from(INFOS_TABLE)
    .select(selectFields)
    .eq("cle", key)
    .maybeSingle();

  if (error) {
    console.error("[!oublier] Erreur Supabase :", error.message);
    await replyWithDelay(message, messages.oublierSupabaseError(), "private");
    return;
  }

  if (!row) {
    const fuzzyKeys = await searchFuzzyKeys(key);
    await replyWithDelay(
      message,
      messages.oublierNotFound(key, fuzzyKeys || []),
      "private"
    );
    return;
  }

  const { error: deleteError } = await supabase
    .from(INFOS_TABLE)
    .delete()
    .eq("cle", key);

  if (deleteError) {
    console.error("[!oublier] Erreur Supabase :", deleteError.message);
    await replyWithDelay(message, messages.oublierSupabaseError(), "private");
    return;
  }

  if (row.media_path) {
    const { error: storageError } = await supabase.storage
      .from(MEDIA_BUCKET)
      .remove([row.media_path]);
    if (storageError) {
      console.warn("[!oublier] Suppression fichier Storage :", storageError.message);
    }
  }

  await replyWithDelay(message, messages.oublierSuccess(key));
  trackCommandSuccess();
}

async function handleInfo(message, userPhone, args) {
  if (args.length < 1) {
    await replyWithDelay(message, messages.infoSyntaxError(), "private");
    return;
  }

  const key = normalizeKey(args[0]);
  const mediaOk = await checkMediaColumns();
  const storageOk = await checkStorageColumns();
  const scopeOk = await checkScopeColumns();
  const fields = ["cle", "contenu", "updated_at"];
  if (mediaOk) fields.push("media_mime", "media_base64");
  if (storageOk) fields.push("media_path");
  if (scopeOk) fields.push("is_public", "created_by");
  const selectFields = fields.join(", ");

  // Scoping v3 : clé publique OU appartenant à l'utilisateur (Section 5.2).
  let query = supabase.from(INFOS_TABLE).select(selectFields).eq("cle", key);
  if (scopeOk) {
    query = userPhone
      ? query.or(`is_public.eq.true,created_by.eq.${userPhone}`)
      : query.eq("is_public", true);
  }
  const { data, error } = await query.maybeSingle();

  if (error) {
    console.error("[!info] Erreur Supabase :", error.message);
    await replyWithDelay(message, messages.infoSupabaseError(), "private");
    return;
  }

  if (data) {
    await deliverInfoResult(message, data, key);
    trackCommandSuccess();
    return;
  }

  // Recherche floue : sur les clés publiques uniquement si scoping actif.
  const fuzzyKeys = scopeOk
    ? await db.searchPublicFuzzy(key).catch(() => null)
    : await searchFuzzyKeys(key);

  if (fuzzyKeys === null) {
    await replyWithDelay(message, messages.infoSupabaseError(), "private");
    return;
  }

  if (fuzzyKeys.length === 0) {
    await replyWithDelay(message, messages.infoFuzzyNone(key), "private");
    return;
  }

  if (fuzzyKeys.length === 1) {
    const fuzzyKey = fuzzyKeys[0];
    const { data: fuzzyRow, error: fuzzyError } = await supabase
      .from(INFOS_TABLE)
      .select(selectFields)
      .eq("cle", fuzzyKey)
      .maybeSingle();

    if (fuzzyError || !fuzzyRow) {
      await replyWithDelay(message, messages.infoFuzzyMultiple(fuzzyKeys));
      return;
    }

    await deliverInfoResult(message, fuzzyRow, fuzzyKey, { approximate: true });
    trackCommandSuccess();
    return;
  }

  await replyWithDelay(message, messages.infoFuzzyMultiple(fuzzyKeys));
}

/** Nombre de clés affichées par page dans !index. */
const INDEX_PAGE_SIZE = 10;

async function handleListe(message, args) {
  const { data, error } = await supabase
    .from(INFOS_TABLE)
    .select("cle, created_by, updated_at")
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("[!index] Erreur Supabase :", error.message);
    await replyWithDelay(message, messages.listeSupabaseError(), "private");
    return;
  }

  if (!data || data.length === 0) {
    await replyWithDelay(message, messages.listeEmpty());
    return;
  }

  const totalPages = Math.ceil(data.length / INDEX_PAGE_SIZE);
  const requestedPage = parseInt(args?.[0], 10);
  const page = Math.min(
    Math.max(Number.isNaN(requestedPage) ? 1 : requestedPage, 1),
    totalPages
  );

  const start = (page - 1) * INDEX_PAGE_SIZE;
  const pageRows = data.slice(start, start + INDEX_PAGE_SIZE);

  await replyWithDelay(
    message,
    messages.listeIndex(pageRows, resolveAuthorDisplay, {
      page,
      totalPages,
      totalCount: data.length,
    })
  );
  trackCommandSuccess();
}

async function handleGroupeId(message, userPhone) {
  if (!canUseGarder(userPhone)) {
    if (!BROOK_MODE && isGroupChat(message)) {
      await replyWithDelay(message, messages.garderAccessDenied(), "private");
    }
    return;
  }

  if (message.from.endsWith("@g.us")) {
    await replyWithDelay(message, messages.groupeIdInGroup(message.from));
    trackCommandSuccess();
    return;
  }

  if (await isPrivateChat(message)) {
    if (CLASS_GROUP_ID) {
      await replyWithDelay(
        message,
        messages.groupeIdPrivateConfigured(CLASS_GROUP_ID)
      );
    } else {
      await replyWithDelay(message, messages.groupeIdPrivateNeedGroup());
    }
    trackCommandSuccess();
    return;
  }
}

async function handleSetup(message, userPhone) {
  if (!canUseGarder(userPhone)) {
    if (!BROOK_MODE && isGroupChat(message)) {
      await replyWithDelay(message, messages.garderAccessDenied(), "private");
    }
    return;
  }

  const privateChat = await isPrivateChat(message);
  const isAdmin = true;
  const mediaEnabled = await checkMediaColumns();

  await replyWithDelay(
    message,
    messages.setupReport(CLASS_GROUP_ID, CRON_TIMEZONE, {
      isAdmin,
      mediaEnabled,
      versionLabel: formatVersionLabel(),
      adminCount: ADMIN_PHONES.length,
    }),
    privateChat ? "public" : "private"
  );
  trackCommandSuccess();
}

async function handleAdmin(message, userPhone) {
  if (!canUseGarder(userPhone)) {
    console.log(
      `[!admin] Refusé — numéro détecté: ${userPhone || "(inconnu)"} | brut: ${message.author || message.from}`
    );
    await replyWithDelay(message, messages.adminAccessDenied(), "private");
    return;
  }

  const indexedCount = await getIndexedCount();
  const mediaEnabled = await checkMediaColumns();

  await replyWithDelay(
    message,
    messages.adminMenu({
      indexedCount,
      versionLabel: formatVersionLabel(),
      mediaEnabled,
      classGroupId: CLASS_GROUP_ID,
      cronTimezone: CRON_TIMEZONE,
      adminCount: ADMIN_PHONES.length,
    }),
    "private"
  );
  trackCommandSuccess();
}

async function handleHumeur(message, args) {
  const userId = message.from;
  const demande = (args[0] || "").trim().toLowerCase();
  const humeurs = mood.listerHumeurs();

  // Sans argument : afficher l'état courant + la liste des modes.
  if (!demande) {
    const choisie = mood.getHumeurChoisie(userId);
    let phantomScore = 0;
    try {
      phantomScore = phantom.calculerScore().score;
    } catch {
      /* PHANTOM indisponible */
    }
    const effective = mood.resoudreHumeur(userId, {
      phantomScore,
      date: new Date(),
    });
    await replyWithDelay(
      message,
      messages.humeurActuelle({ choisie, effective, humeurs }),
      "private"
    );
    trackCommandSuccess();
    return;
  }

  // Argument fourni : tenter de changer d'humeur.
  if (!mood.setHumeur(userId, demande)) {
    await replyWithDelay(message, messages.humeurInconnue(demande, humeurs), "private");
    return;
  }

  const info = mood.infoHumeur(demande);
  await replyWithDelay(
    message,
    messages.humeurChangee({
      key: demande,
      emoji: info.emoji,
      label: info.label,
      description: info.description,
    }),
    "private"
  );
  trackCommandSuccess();
}

async function handleAide(message, userPhone) {
  const chat = await message.getChat().catch(() => null);
  const indexedCount = await getIndexedCount();
  const mediaEnabled = await checkMediaColumns();

  await replyWithDelay(
    message,
    messages.aide({
      indexedCount,
      versionLabel: formatVersionLabel(),
      latencyLabel: formatLatencyLabel(),
      isAdmin: canUseGarder(userPhone),
      inGroup: chat?.isGroup === true,
      mediaEnabled,
    })
  );
  trackCommandSuccess();
}

async function handleAnonyme(message, args) {
  const chat = await message.getChat();

  if (chat.isGroup) {
    await replyWithDelay(message, messages.anonymeNotPrivate(), "ephemeral");
    if (BROOK_MODE) {
      try {
        await message.delete(true);
      } catch (err) {
        console.warn("[!anonyme] Suppression message groupe impossible :", err.message);
      }
    }
    return;
  }

  if (!CLASS_GROUP_ID) {
    await replyWithDelay(message, messages.anonymeNotConfigured(), "private");
    return;
  }

  const question = args.join(" ").trim();
  if (!question) {
    await replyWithDelay(message, messages.anonymeSyntaxError(), "private");
    return;
  }

  if (containsBadWord(question)) {
    await replyWithDelay(message, messages.anonymeBadWords(), "private");
    return;
  }

  const userPhone = await resolveUserPhone(message);

  let isMember = false;
  try {
    isMember = await isUserInClassGroup(message.client, userPhone);
  } catch (err) {
    console.error("[!anonyme] Vérification membre groupe :", err.message);
    await replyWithDelay(message, messages.anonymeSendError());
    return;
  }

  if (!isMember) {
    await replyWithDelay(message, messages.anonymeNotMember(), "private");
    return;
  }

  console.log(`[!anonyme] Membre vérifié (log admin): ${userPhone || "(inconnu)"}`);

  try {
    await sleep(randomResponseDelay());
    await sendBotMessage(
      message.client,
      CLASS_GROUP_ID,
      messages.anonymeForwarded(question)
    );
    await replyWithDelay(message, messages.anonymeSuccess());
    trackCommandSuccess();
  } catch (err) {
    console.error("[!anonyme] Erreur envoi groupe :", err.message);
    await replyWithDelay(message, messages.anonymeSendError());
  }
}

// ---------------------------------------------------------------------------
// Mode Quiz — une session active par chat (60 s)
// ---------------------------------------------------------------------------

/** chatId → { answer, questionMsgId, timer, solved } */
const activeQuizSessions = new Map();

/** Tags des quiz disponibles (clés quiz_*) — null si erreur Supabase. */
async function fetchQuizTags() {
  const { data, error } = await supabase
    .from(INFOS_TABLE)
    .select("cle")
    .like("cle", `${QUIZ_PREFIX}%`)
    .order("cle")
    .limit(20);

  if (error) {
    console.error("[quiz] Liste des quiz :", error.message);
    return null;
  }
  return (data || []).map((row) => quizTagFromKey(row.cle));
}

function clearQuizSession(chatId) {
  const session = activeQuizSessions.get(chatId);
  if (session?.timer) clearTimeout(session.timer);
  activeQuizSessions.delete(chatId);
}

async function handleQuiz(message, args) {
  const chatId = message.from;
  const tagArg = (args[0] || "").trim();

  // !quiz sans tag → catalogue des quiz disponibles.
  if (!tagArg) {
    const tags = await fetchQuizTags();
    if (tags === null) {
      await replyWithDelay(message, messages.quizSupabaseError(), "private");
      return;
    }
    await replyWithDelay(message, messages.quizList(tags));
    return;
  }

  if (activeQuizSessions.has(chatId)) {
    await replyWithDelay(message, messages.quizAlreadyRunning(), "private");
    return;
  }

  const key = quizKeyFromTag(normalizeKey(tagArg));
  const tag = quizTagFromKey(key);

  const { data: row, error } = await supabase
    .from(INFOS_TABLE)
    .select("cle, contenu")
    .eq("cle", key)
    .maybeSingle();

  if (error) {
    console.error("[quiz] Erreur Supabase :", error.message);
    await replyWithDelay(message, messages.quizSupabaseError(), "private");
    return;
  }

  if (!row) {
    const tags = await fetchQuizTags();
    await replyWithDelay(
      message,
      messages.quizNotFound(tag, tags || []),
      "private"
    );
    return;
  }

  const { question, answer } = parseQuizContent(row.contenu);

  if (!question || !answer) {
    await replyWithDelay(message, messages.quizInvalidContent(key), "private");
    return;
  }

  let sent;
  try {
    await sleep(randomResponseDelay());
    sent = await message.reply(
      messages.formaterPourWhatsApp(messages.quizQuestion(tag, question))
    );
    trackBotMessageSent();
  } catch (err) {
    console.error("[quiz] Envoi de la question échoué :", err.message);
    return;
  }

  const timer = setTimeout(async () => {
    const session = activeQuizSessions.get(chatId);
    if (!session || session.solved) return;
    clearQuizSession(chatId);
    try {
      await sendBotMessage(message.client, chatId, messages.quizTimeout(answer));
      console.log(`[quiz] Temps écoulé pour ${key} (${chatId}).`);
    } catch (err) {
      // Le bot peut s'être déconnecté pendant les 60 s — pas de crash.
      console.error("[quiz] Envoi temps écoulé échoué :", err.message);
    }
  }, QUIZ_DURATION_MS);

  activeQuizSessions.set(chatId, {
    answer,
    questionMsgId: sent.id?._serialized || null,
    timer,
    solved: false,
  });

  console.log(`[quiz] Session lancée : ${key} (${chatId}) — 60 s.`);
  trackCommandSuccess();
}

/** Nom affichable du gagnant (pushname → name → nom configuré → générique). */
async function resolveWinnerName(message) {
  try {
    const contact = await message.getContact();
    if (contact?.pushname) return contact.pushname;
    if (contact?.name) return contact.name;
  } catch {
    /* repli ci-dessous */
  }

  const phone = await resolveUserPhone(message);
  return resolveAuthorDisplay(phone) || "Un étudiant";
}

/**
 * Tentative de réponse au quiz actif : message citant la question du bot.
 * Retourne true si le message a été consommé par le quiz.
 */
async function maybeHandleQuizAnswer(message, body) {
  const session = activeQuizSessions.get(message.from);
  if (!session || session.solved) return false;
  if (!message.hasQuotedMsg) return false;

  let quoted;
  try {
    quoted = await message.getQuotedMessage();
  } catch (err) {
    console.warn("[quiz] Lecture de la citation impossible :", err.message);
    return false;
  }

  if (!quoted?.fromMe) return false;
  const quotedId = quoted.id?._serialized || null;
  if (!quotedId || quotedId !== session.questionMsgId) return false;

  try {
    if (isCorrectAnswer(body, session.answer)) {
      session.solved = true;
      clearQuizSession(message.from);
      const winnerName = await resolveWinnerName(message);
      await replyWithDelay(message, messages.quizWin(winnerName, session.answer));
      console.log(`[quiz] Victoire de ${winnerName} (${message.from}).`);
    } else {
      await replyWithDelay(message, messages.quizWrongAnswer(), "ephemeral");
    }
  } catch (err) {
    console.error("[quiz] Traitement de la réponse échoué :", err.message);
  }

  return true;
}

// ---------------------------------------------------------------------------
// Synthèse hebdomadaire (cron)
// ---------------------------------------------------------------------------

async function sendWeeklySummary(client) {
  if (!CLASS_GROUP_ID) {
    console.warn("[cron] Synthèse hebdo ignorée — CLASS_GROUP_ID non configuré.");
    return;
  }

  console.log("[cron] Exécution synthèse hebdomadaire…");

  const mediaOk = await checkMediaColumns();
  const selectFields = mediaOk
    ? "cle, contenu, media_mime, updated_at"
    : "cle, contenu, updated_at";

  const { data, error } = await supabase
    .from(INFOS_TABLE)
    .select(selectFields)
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("[cron] Erreur Supabase :", error.message);
    return;
  }

  const text = messages.weeklySummary(data || []);

  try {
    await sendBotMessage(client, CLASS_GROUP_ID, text);
    console.log("[cron] Synthèse hebdomadaire envoyée au groupe.");
  } catch (err) {
    console.error("[cron] Erreur envoi WhatsApp :", err.message);
  }
}

function scheduleWeeklyCron(client) {
  cron.schedule(
    "0 19 * * 0",
    () => {
      if (!clientReady) {
        console.warn("[cron] Client non prêt — synthèse ignorée.");
        return;
      }
      sendWeeklySummary(client).catch((err) => {
        console.error("[cron] Erreur inattendue :", err);
      });
    },
    { timezone: CRON_TIMEZONE }
  );

  console.log(
    `📅 Synthèse hebdomadaire planifiée : dimanche 19:00 (${CRON_TIMEZONE})`
  );
}

// ---------------------------------------------------------------------------
// Rappels d'échéances J-3 / J-1 (cron quotidien 19h)
// ---------------------------------------------------------------------------

/**
 * Rappels v3 : parcourt les ressources publiques, détecte les échéances à
 * J-3 / J-1 via dateParser, envoie une carte par échéance avec anti-doublon
 * (table rappels_envoyes). Nécessite migration_v3.sql.
 */
async function sendDeadlineRemindersV3(client) {
  const ressources = await db.getAllRessourcesPubliques();
  let envoyes = 0;

  for (const ressource of ressources) {
    const dates = extraireDate(ressource.valeur || "");

    for (const { label, joursRestants } of dates) {
      if (joursRestants !== 3 && joursRestants !== 1) continue;

      const typeRappel = joursRestants === 3 ? "J-3" : "J-1";
      if (await db.rappelDejaEnvoye(ressource.id, typeRappel)) continue;

      const texte = messages.genererCarte({
        titre: "⏰ RAPPEL BROOK",
        champs: [
          { emoji: "📌", label: "Événement", valeur: ressource.cle },
          { emoji: "📅", label: "Date", valeur: label },
          {
            emoji: "⏳",
            label: "Dans",
            valeur: `${joursRestants} jour${joursRestants > 1 ? "s" : ""}`,
          },
        ],
        footer: "Prépare-toi. Tu peux le faire. 💪",
      });

      await sleep(1000 + Math.random() * 1000);
      await sendBotMessage(client, CLASS_GROUP_ID, texte);
      await db.marquerRappelEnvoye(ressource.id, typeRappel);
      envoyes += 1;
    }
  }

  console.log(`[rappel] v3 — ${envoyes} rappel(s) envoyé(s).`);
}

async function sendDeadlineReminders(client) {
  if (!CLASS_GROUP_ID) {
    console.warn("[rappel] Rappels ignorés — CLASS_GROUP_ID non configuré.");
    return;
  }

  console.log("[rappel] Analyse des échéances J-3 / J-1…");

  // Avec migration_v3 → moteur v3 (anti-doublon). Sinon → moteur legacy.
  const scopeOk = await checkScopeColumns();
  if (scopeOk) {
    try {
      await sendDeadlineRemindersV3(client);
    } catch (err) {
      console.error("[rappel] v3 — erreur :", err.message);
    }
    return;
  }

  let rows;
  try {
    const { data, error } = await supabase
      .from(INFOS_TABLE)
      .select("cle, contenu");
    if (error) {
      console.error("[rappel] Erreur Supabase :", error.message);
      return;
    }
    rows = data || [];
  } catch (err) {
    console.error("[rappel] Erreur Supabase :", err.message);
    return;
  }

  const items = findUpcomingDeadlines(rows, { timezone: CRON_TIMEZONE });

  if (items.length === 0) {
    console.log("[rappel] Aucune échéance à J-3 ou J-1 — aucun envoi.");
    return;
  }

  try {
    await sendBotMessage(client, CLASS_GROUP_ID, messages.deadlineReminder(items));
    console.log(`[rappel] Alerte envoyée au groupe (${items.length} échéance(s)).`);
  } catch (err) {
    console.error("[rappel] Erreur envoi WhatsApp :", err.message);
  }
}

/** Numéro de semaine ISO approximatif au format 'YYYY-WW'. */
function getSemaineActuelle() {
  const now = new Date();
  const debut = new Date(now.getFullYear(), 0, 1);
  const semaine = Math.ceil(((now - debut) / 86400000 + debut.getDay() + 1) / 7);
  return `${now.getFullYear()}-W${String(semaine).padStart(2, "0")}`;
}

/**
 * Baromètre PHANTOM hebdomadaire — lundi 08h00 (Section 9.4).
 * Publie le rapport, journalise en base, alerte l'admin si seuil dépassé,
 * puis réinitialise les métriques.
 */
async function sendPhantomReport(client) {
  if (!CLASS_GROUP_ID) {
    console.warn("[phantom] Rapport ignoré — CLASS_GROUP_ID non configuré.");
    return;
  }

  const { rapport, score } = phantom.genererRapportHebdo();
  const metrics = phantom.getMetrics();

  try {
    await db.enregistrerPhantom({
      score_stress: score,
      semaine: getSemaineActuelle(),
      message_count: metrics.messageCount,
      night_messages: metrics.nightMessages,
      stress_hits: metrics.stressKeywordHits,
      panic_hits: metrics.panicKeywordHits,
      questions_count: metrics.questionsCount,
    });
  } catch (err) {
    console.warn("[phantom] Journalisation échouée :", err.message);
  }

  try {
    await sleep(1000);
    await sendBotMessage(client, CLASS_GROUP_ID, rapport);
    console.log(`[phantom] Baromètre publié (score ${score}).`);
  } catch (err) {
    console.error("[phantom] Envoi rapport :", err.message);
  }

  const seuil = PHANTOM_STRESS_THRESHOLD;
  if (score >= seuil && RELAY_ADMIN_NUMBER) {
    try {
      await sendBotMessage(
        client,
        `${RELAY_ADMIN_NUMBER}@c.us`,
        phantom.genererAlerte(score, seuil)
      );
      console.log("[phantom] Alerte admin envoyée.");
    } catch (err) {
      console.error("[phantom] Envoi alerte admin :", err.message);
    }
  }

  phantom.resetMetrics();
}

function schedulePhantomReport(client) {
  cron.schedule(
    "0 8 * * 1",
    () => {
      if (!clientReady) {
        console.warn("[phantom] Client non prêt — rapport ignoré.");
        return;
      }
      sendPhantomReport(client).catch((err) => {
        console.error("[phantom] Erreur inattendue :", err);
      });
    },
    { timezone: CRON_TIMEZONE }
  );

  console.log(`📊 Baromètre PHANTOM planifié : lundi 08:00 (${CRON_TIMEZONE})`);
}

function scheduleDeadlineReminders(client) {
  cron.schedule(
    "0 19 * * *",
    () => {
      if (!clientReady) {
        console.warn("[rappel] Client non prêt — rappel ignoré.");
        return;
      }
      sendDeadlineReminders(client).catch((err) => {
        console.error("[rappel] Erreur inattendue :", err);
      });
    },
    { timezone: CRON_TIMEZONE }
  );

  console.log(
    `⏳ Rappels d'échéances planifiés : tous les jours 19:00 (${CRON_TIMEZONE})`
  );
}

// ---------------------------------------------------------------------------
// Écoute globale — suggestion !info
// ---------------------------------------------------------------------------

function containsEvaluationKeyword(text) {
  const lower = text.toLowerCase();
  return EVALUATION_KEYWORDS.some((keyword) => {
    const pattern = new RegExp(`\\b${keyword}\\b`, "i");
    return pattern.test(lower);
  });
}

async function suggestInfoIfRelevant(message, body) {
  if (body.startsWith("!")) return;
  if (!containsEvaluationKeyword(body)) return;
  const visibility = isGroupChat(message) ? "private" : "public";
  await replyWithDelay(message, messages.suggestInfoContextual(), visibility);
}

// ---------------------------------------------------------------------------
// Client WhatsApp
// ---------------------------------------------------------------------------

const CHROME_PATHS = [
  // Windows
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  // Linux (VPS Ubuntu — voir DEPLOIEMENT-VPS.md)
  "/usr/bin/google-chrome-stable",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium-browser",
  "/usr/bin/chromium",
  "/snap/bin/chromium",
];

function resolveBrowserPath() {
  return CHROME_PATHS.find((path) => fs.existsSync(path));
}

const browserPath = resolveBrowserPath();
if (!browserPath) {
  const hint =
    process.platform === "win32"
      ? "Installe Google Chrome ou Microsoft Edge."
      : "Installe Google Chrome ou Chromium (apt install google-chrome-stable ou chromium-browser). Voir DEPLOIEMENT-VPS.md.";
  throw new Error(`Navigateur introuvable pour Puppeteer. ${hint}`);
}

const client = new Client({
  authStrategy: new LocalAuth({
    dataPath: "./.wwebjs_auth",
  }),
  puppeteer: {
    headless: true,
    executablePath: browserPath,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  },
});

client.on("qr", async (qr) => {
  console.log("\n📱 Scanne ce QR code avec WhatsApp (Appareils liés) :\n");
  qrcode.generate(qr, { small: true });

  const qrPath = "./qr-code.png";
  await QRCode.toFile(qrPath, qr, { width: 400, margin: 2 });
  console.log(`\n🖼️  QR code aussi sauvegardé dans : ${qrPath}\n`);
});

client.on("authenticated", () => {
  console.log("✅ Authentification réussie — session sauvegardée.");
});

client.on("auth_failure", (msg) => {
  console.error("❌ Échec d'authentification :", msg);
});

/** Met à jour bot_stats.active_groups (nombre de groupes WhatsApp du bot). */
async function refreshActiveGroupsCount() {
  try {
    const chats = await client.getChats();
    const groupCount = chats.filter((c) => c.isGroup === true).length;
    await setActiveGroups(groupCount);
    console.log(`[stats] Groupes actifs : ${groupCount}`);
  } catch (err) {
    console.warn("[stats] Comptage groupes :", err.message);
  }
}

client.on("ready", async () => {
  clientReady = true;
  console.log("🤖 Bot prêt ! En écoute des messages...");
  console.log(`📦 Version : ${formatVersionLabel()}`);
  console.log(
    BROOK_MODE
      ? "[brook] Mode silencieux actif"
      : "[brook] Mode silencieux désactivé (réponses publiques en groupe — debug)"
  );
  if (LLM_ENABLED) {
    console.log(
      `🧠 Cerveau BROOK : ${LLM_PROVIDER === "ollama" ? `Ollama local (${OLLAMA_MODEL})` : "Groq cloud"}`
    );
  } else {
    console.log("🧠 Cerveau BROOK : désactivé (aucun LLM configuré)");
  }
  console.log(
    "🔐 Session persistante (.wwebjs_auth) — reconnexion sans QR code si session valide."
  );
  checkMediaColumns().catch((err) => {
    console.warn("[schema] Vérification colonnes média :", err.message);
  });
  checkStorageColumns().catch((err) => {
    console.warn("[schema] Vérification colonne media_path :", err.message);
  });
  ensureMediaBucket().catch((err) => {
    console.warn("[storage] Vérification bucket :", err.message);
  });
  printSetupBanner(
    { CLASS_GROUP_ID, CRON_TIMEZONE, ADMIN_PHONES },
    { title: "CONFIGURATION — BOT PRÊT" }
  );
  refreshActiveGroupsCount().catch(() => {});
  scheduleWeeklyCron(client);
  scheduleDeadlineReminders(client);
  schedulePhantomReport(client);
  checkScopeColumns().catch((err) => {
    console.warn("[schema] Vérification colonnes scoping v3 :", err.message);
  });

  if (CLASS_GROUP_ID) {
    runCatchUp(client).catch((err) => {
      console.error("[catchup] Erreur inattendue :", err);
    });
    runGeminiReconnectionSummary(client).catch((err) => {
      console.error("[gemini] Erreur inattendue :", err);
    });
  } else {
    console.warn("[catchup] Reprise désactivée — CLASS_GROUP_ID non configuré.");
  }
});

client.on("message", async (message) => {
  try {
    if (message.fromMe) return;

    // Ignorer les stories/statuts et les canaux/newsletters : WhatsApp Web ne
    // permet pas d'y répondre (client.sendMessage planterait sur la branche
    // « status » de la lib) et BROOK n'a rien à y faire.
    if (
      message.from === "status@broadcast" ||
      message.from.endsWith("@broadcast") ||
      message.from.endsWith("@newsletter")
    ) {
      return;
    }

    if (message.from.endsWith("@g.us")) {
      logGroupIdOnce(message.from);

      if (CLASS_GROUP_ID && message.from === CLASS_GROUP_ID) {
        const ts = (message.timestamp || Math.floor(Date.now() / 1000)) * 1000;
        markGroupMessageProcessed(ts);
      }
    }

    const body = (message.body || "").trim();
    const userPhone = await resolveUserPhone(message);

    if (body.startsWith("!")) {
      const parts = body.split(/\s+/);
      const command = parts[0].toLowerCase();
      const args = parts.slice(1);

      if (COOLDOWN_COMMANDS.has(command)) {
        if (isOnCooldown(userPhone)) {
          await replyWithDelay(message, messages.cooldown(), "private");
          return;
        }
        markCommand(userPhone);
      } else {
        // Mode silencieux : commande ! inconnue → ignorée sans réponse
        return;
      }

      if (command === "!garder") {
        await handleGarder(message, userPhone, args);
      } else if (command === "!supprimer") {
        await handleSupprimer(message, userPhone, args);
      } else if (command === "!mes-infos") {
        await handleMesInfos(message, userPhone);
      } else if (command === "!oublier") {
        // v3 : !oublier réinitialise la mémoire conversationnelle du cerveau.
        brain.resetHistorique(message.from);
        await replyWithDelay(message, messages.brainResetOk(), "private");
        trackCommandSuccess();
      } else if (command === "!info") {
        await handleInfo(message, userPhone, args);
      } else if (
        command === "!index" ||
        command === "!liste" ||
        command === "!cles"
      ) {
        await handleListe(message, args);
      } else if (command === "!anonyme") {
        await handleAnonyme(message, args);
      } else if (command === "!quiz") {
        await handleQuiz(message, args);
      } else if (command === "!ask") {
        const question = args.join(" ").trim();
        if (!question) {
          await replyWithDelay(message, messages.cortexAskSyntax(), "private");
        } else {
          await cortex.ask(message, question);
          trackCommandSuccess();
        }
      } else if (command === "!cours") {
        await cortex.listerCours(message);
        trackCommandSuccess();
      } else if (command === "!vibe") {
        await phantom.afficherVibe(message);
        trackCommandSuccess();
      } else if (command === "!humeur") {
        await handleHumeur(message, args);
      } else if (command === "!setup") {
        await handleSetup(message, userPhone);
      } else if (
        command === "!groupeid" ||
        command === "!idgroupe" ||
        command === "!groupid"
      ) {
        await handleGroupeId(message, userPhone);
      } else if (command === "!admin") {
        await handleAdmin(message, userPhone);
      } else if (command === "!aide") {
        await handleAide(message, userPhone);
      }

      return;
    }

    if (!body && !message.hasMedia && !message.hasQuotedMsg) return;

    // PHANTOM : collecte passive de métriques (groupe de classe uniquement).
    if (CLASS_GROUP_ID && message.from === CLASS_GROUP_ID) {
      phantom.analyserMessage(message);
    }

    // CORTEX : document tagué (#cours, #tp, …) — fichier joint OU réponse à un fichier.
    if (LLM_ENABLED) {
      const caption = body.toLowerCase();
      const estCours = CORTEX_TAGS.some((tag) => caption.includes(tag));
      if (estCours && (await cortex.aDocumentIngestible(message))) {
        await cortex.ingerer(message);
        return;
      }
    }

    // Quiz actif : un message citant la question du bot est une tentative.
    if (await maybeHandleQuizAnswer(message, body)) return;

    // Cerveau BROOK : DM (si activé) ou mention du déclencheur en groupe.
    if (body && LLM_ENABLED) {
      const estGroupe = message.from.endsWith("@g.us");
      const mentionneBrook = body
        .toLowerCase()
        .includes((BRAIN_GROUP_TRIGGER || "brook").toLowerCase());

      if ((!estGroupe && BRAIN_DM_ALWAYS) || mentionneBrook) {
        await brain.repondre(message, async (t) => {
          await message.reply(t);
          trackBotMessageSent();
        });
        return;
      }
    }

    if (body) await suggestInfoIfRelevant(message, body);
  } catch (err) {
    console.error("[message] Erreur inattendue :", err);
  }
});

client.on("disconnected", (reason) => {
  clientReady = false;
  console.warn("⚠️ Client déconnecté :", reason);
  markDisconnected();

  // Reconnexion automatique (Section 1.4) — relance après 30 s.
  console.error(`[BROOK] Déconnexion WhatsApp : ${reason}`);
  console.log("[BROOK] Tentative de reconnexion dans 30 secondes...");
  setTimeout(async () => {
    try {
      await client.initialize();
      console.log("[BROOK] Reconnexion initialisée.");
    } catch (err) {
      console.error("[BROOK] Échec de reconnexion :", err.message);
    }
  }, 30000);
});

console.log("🚀 Démarrage du bot WhatsApp...");
printSetupBanner(
  { CLASS_GROUP_ID, CRON_TIMEZONE, ADMIN_PHONES },
  { title: "CONFIGURATION — AU DÉMARRAGE" }
);
client.initialize();
