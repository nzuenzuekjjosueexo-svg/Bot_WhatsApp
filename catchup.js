/**
 * Reprise après coupure réseau — analyse des messages manqués sans !garder.
 */

const fs = require("fs");
const path = require("path");
const {
  CLASS_GROUP_ID,
  DELEGATE_PHONE,
  ADMIN_PHONES,
  EVALUATION_KEYWORDS,
  RESPONSE_DELAY_MIN_MS,
  RESPONSE_DELAY_MAX_MS,
  resolveAuthorDisplay,
} = require("./config");
const messages = require("./messages");
const { trackBotMessageSent } = require("./stats");

const STATE_FILE = path.join(__dirname, ".bot_state.json");
const MAX_REPORT_ITEMS = 8;
const MESSAGE_TRUNCATE = 120;
const MIN_MESSAGE_LENGTH = 30;
const MIN_WORD_COUNT = 5;
const RELEVANCE_THRESHOLD = 5;
const REJECT_PENALTY = 2;
const ADMIN_BONUS = 5;
const DEBOUNCE_SAVE_MS = 30000;
const CATCHUP_SYNC_DELAY_MS = 4000;
const FIRST_BOOT_LOOKBACK_MS = 60 * 60 * 1000;
const FETCH_LIMIT = 100;

const DATE_TIME_PATTERNS = [
  /\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/i,
  /\b(demain|aujourd'hui|après-demain|apres-demain|hier)\b/i,
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/,
  /\b\d{1,2}h(?:\d{2})?\b/i,
  /\bà\s+\d{1,2}h/i,
  /\b\d{1,2}:\d{2}\b/,
];

const LOCATION_PATTERNS = [
  /\b(salle|amphi|amphithéâtre|amphitheatre|room|bureau|labo|laboratoire)\b/i,
];

/**
 * Mots parasites du chat — chaque occurrence retire REJECT_PENALTY points.
 * Le « ? » est compté à part (chaque ? = pénalité, les questions ne sont
 * presque jamais des infos à enregistrer).
 */
const STOP_WORDS_REJET = [
  "mdr",
  "lol",
  "ok",
  "merci",
  "ah",
  "ouais",
  "gars",
];

const INFO_KEYWORDS = [
  "rendu",
  "deadline",
  "report",
  "annulé",
  "annule",
  "déplacé",
  "deplace",
  "reporté",
  "reporte",
  "maintenu",
  "modifié",
  "modifie",
  "horaire",
  "échéance",
  "echeance",
];

const EMOJI_ONLY_RE =
  /^[\s\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}\u{E0020}-\u{E007F}]+$/u;

/** Smart tagging — clés suggérées selon le contenu (pas de info_DDMM générique). */
const SMART_TAG_RULES = [
  { pattern: /\bdevops\b/i, key: "devops_tp" },
  {
    pattern: /\b(examen|examens|eval|évaluation|evaluation|partiel|interro)\b/i,
    key: "eval_planning",
  },
  { pattern: /\balgo(?:rithmique)?\b/i, key: "algo_tp" },
  { pattern: /\bbdd\b|\bbase\s+de\s+données\b/i, key: "bdd_tp" },
];

const STOP_WORDS = new Set([
  "le",
  "la",
  "les",
  "un",
  "une",
  "des",
  "de",
  "du",
  "au",
  "aux",
  "et",
  "ou",
  "ok",
  "oui",
  "non",
  "merci",
  "bonjour",
  "bonsoir",
  "salut",
  "stp",
  "svp",
  "pour",
  "dans",
  "sur",
  "avec",
  "est",
  "cest",
  "c",
  "a",
  "il",
  "je",
  "elle",
  "on",
  "nous",
  "vous",
  "ils",
  "elles",
  "demain",
  "aujourdhui",
  "hier",
  "pardon",
  "dsl",
  "mdr",
  "lol",
  "bon",
  "aucune",
  "manque",
  "ca",
  "alors",
  "donc",
  "mais",
  "car",
  "si",
  "ne",
  "pas",
  "plus",
  "tres",
  "bien",
  "super",
  "genial",
  "peut",
  "faut",
  "doit",
  "sont",
  "ete",
  "avoir",
  "faire",
  "dit",
  "dis",
  "quoi",
  "comment",
  "pourquoi",
  "quand",
  "quel",
  "quelle",
  "quels",
  "quelles",
  "celui",
  "celle",
  "ceux",
  "celles",
  "tout",
  "tous",
  "toute",
  "toutes",
  "rien",
  "personne",
  "quelqu",
  "quelquun",
  "meme",
  "aussi",
  "encore",
  "deja",
  "jamais",
  "toujours",
  "souvent",
  "parfois",
  "maintenant",
]);

/** Interjections / amorces vides — ignorées en tête de message pour suggestKey. */
const KEY_REJECT_START = new Set([
  "bon",
  "aucune",
  "manque",
  "il",
  "je",
  "ca",
  "ok",
  "eh",
  "ah",
  "oh",
  "hein",
  "voila",
  "enfin",
  "bref",
  "sinon",
  "du",
  "coup",
]);

let stateCache = null;
let saveTimer = null;
let dirty = false;

function defaultState() {
  return {
    lastConnectedAt: null,
    lastMessageProcessedAt: null,
    wasDisconnected: false,
    disconnectedAt: null,
  };
}

function loadState() {
  if (stateCache) return { ...stateCache };

  if (!fs.existsSync(STATE_FILE)) {
    stateCache = defaultState();
    return { ...stateCache };
  }

  try {
    const raw = fs.readFileSync(STATE_FILE, "utf8");
    stateCache = { ...defaultState(), ...JSON.parse(raw) };
  } catch (err) {
    console.warn("[catchup] État illisible, réinitialisation :", err.message);
    stateCache = defaultState();
  }

  return { ...stateCache };
}

function saveStateImmediate(partial) {
  stateCache = { ...loadState(), ...partial };
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(stateCache, null, 2), "utf8");
    dirty = false;
  } catch (err) {
    console.error("[catchup] Impossible de sauvegarder l'état :", err.message);
  }
}

function scheduleSave(partial) {
  stateCache = { ...loadState(), ...partial };
  dirty = true;

  if (saveTimer) return;

  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!dirty) return;
    try {
      fs.writeFileSync(STATE_FILE, JSON.stringify(stateCache, null, 2), "utf8");
      dirty = false;
    } catch (err) {
      console.error("[catchup] Sauvegarde différée échouée :", err.message);
    }
  }, DEBOUNCE_SAVE_MS);
}

function isFirstBoot() {
  return !fs.existsSync(STATE_FILE);
}

function normalizePhone(contactId) {
  if (!contactId) return "";
  return contactId.replace(/@c\.us$|@g\.us$|@lid$/, "").replace(/\D/g, "");
}

async function resolveUserPhone(message) {
  const rawId = message.author || message.from;
  if (!rawId) return "";

  try {
    const [mapping] = await message.client.getContactLidAndPhone([rawId]);
    if (mapping?.pn) {
      return normalizePhone(mapping.pn);
    }
  } catch {
    /* fallback ci-dessous */
  }

  try {
    const contact = await message.getContact();
    if (contact?.number) {
      return String(contact.number).replace(/\D/g, "");
    }
    if (contact?.id?.user) {
      return normalizePhone(contact.id.user);
    }
  } catch {
    /* fallback ci-dessous */
  }

  return normalizePhone(rawId);
}

function isPureEmojiOrSticker(body, message) {
  const type = message.type;
  if (type === "sticker" || type === "ptt" || type === "audio") return true;
  if (!body) return true;
  return EMOJI_ONLY_RE.test(body);
}

function matchesPatterns(text, patterns) {
  return patterns.some((pattern) => pattern.test(text));
}

function containsEvaluationKeyword(text) {
  const lower = text.toLowerCase();
  return EVALUATION_KEYWORDS.some((keyword) => {
    const pattern = new RegExp(`\\b${keyword}\\b`, "i");
    return pattern.test(lower);
  });
}

function normalizeWord(word) {
  return String(word)
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]/gi, "");
}

function isRejectedKeyWord(normalized) {
  return STOP_WORDS.has(normalized) || KEY_REJECT_START.has(normalized);
}

function normalizeBodyForCompare(body) {
  return (body || "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Génère une clé intelligente pour !garder (smart tagging). */
function suggestKey(body) {
  const lower = body.toLowerCase();

  for (const rule of SMART_TAG_RULES) {
    if (rule.pattern.test(lower)) {
      return rule.key;
    }
  }

  const words = body
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  let startIdx = 0;
  while (startIdx < words.length) {
    const normalized = normalizeWord(words[startIdx]);
    if (isRejectedKeyWord(normalized)) {
      startIdx += 1;
    } else {
      break;
    }
  }

  for (let i = startIdx; i < words.length; i++) {
    const normalized = normalizeWord(words[i]);
    if (normalized.length >= 3 && !isRejectedKeyWord(normalized)) {
      return normalized.slice(0, 32);
    }
  }

  return "info_generale";
}

function truncateText(text, max = MESSAGE_TRUNCATE) {
  const oneLine = text.replace(/\s+/g, " ").trim();
  if (oneLine.length <= max) return oneLine;
  return `${oneLine.slice(0, max - 1)}…`;
}

function summarizeReason(reasons) {
  return reasons.slice(0, 2).join(", ");
}

/** Compte les occurrences de mots parasites (limites de mots) + chaque « ? ». */
function countRejectOccurrences(body) {
  const normalized = body
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

  let count = 0;

  for (const word of STOP_WORDS_REJET) {
    const matches = normalized.match(new RegExp(`\\b${word}\\b`, "gi"));
    if (matches) count += matches.length;
  }

  const questionMarks = body.match(/\?/g);
  if (questionMarks) count += questionMarks.length;

  return count;
}

/**
 * Analyse un message pour détecter une info potentiellement non enregistrée.
 * Pertinent si score final >= RELEVANCE_THRESHOLD (5).
 */
function analyzeMessage(message, body, authorPhone) {
  if (message.fromMe) {
    return { relevant: false, reason: "message du bot", score: 0 };
  }

  if (!body || body.startsWith("!")) {
    return { relevant: false, reason: "commande ou vide", score: 0 };
  }

  if (body.length < MIN_MESSAGE_LENGTH) {
    return {
      relevant: false,
      reason: `message trop court (< ${MIN_MESSAGE_LENGTH} car.)`,
      score: 0,
    };
  }

  // Filtre de ratio : moins de 5 mots = exclu, peu importe les mots-clés.
  const wordCount = body.split(/\s+/).filter(Boolean).length;
  if (wordCount < MIN_WORD_COUNT) {
    return {
      relevant: false,
      reason: `moins de ${MIN_WORD_COUNT} mots`,
      score: 0,
    };
  }

  if (isPureEmojiOrSticker(body, message)) {
    return { relevant: false, reason: "emoji/sticker", score: 0 };
  }

  const lower = body.toLowerCase();
  let score = 0;
  const reasons = [];

  if (containsEvaluationKeyword(body)) {
    score += 3;
    reasons.push("mot-clé évaluation");
  }

  if (matchesPatterns(lower, DATE_TIME_PATTERNS)) {
    score += 2;
    reasons.push("date/heure");
  }

  if (matchesPatterns(lower, LOCATION_PATTERNS)) {
    score += 2;
    reasons.push("lieu");
  }

  if (INFO_KEYWORDS.some((word) => lower.includes(word))) {
    score += 2;
    reasons.push("info pratique");
  }

  if (body.length > 40) {
    score += 1;
    reasons.push("message détaillé");
  }

  // Pénalités : -2 par mot parasite (mdr, lol, ok…) et par « ? ».
  const rejectHits = countRejectOccurrences(body);
  if (rejectHits > 0) {
    score -= rejectHits * REJECT_PENALTY;
    reasons.push(`-${rejectHits * REJECT_PENALTY} (mots parasites/questions)`);
  }

  // Bonus massif admin : un délégué qui écrit est presque toujours pertinent.
  const isAdmin = ADMIN_PHONES.includes(authorPhone);
  if (isAdmin) {
    score += ADMIN_BONUS;
    reasons.push("message admin (+5)");
  }

  const relevant = score >= RELEVANCE_THRESHOLD;

  return {
    relevant,
    reason: summarizeReason(reasons),
    score,
    isAdmin,
    suggestedKey: suggestKey(body),
  };
}

async function fetchMissedMessages(client, groupId, sinceTimestamp) {
  try {
    const chat = await client.getChatById(groupId);
    const fetched = await chat.fetchMessages({ limit: FETCH_LIMIT });

    return fetched.filter((msg) => {
      const ts = (msg.timestamp || 0) * 1000;
      return ts > sinceTimestamp && !msg.fromMe;
    });
  } catch (err) {
    console.error("[catchup] fetchMessages échoué :", err.message);
    throw err;
  }
}

async function enrichMissedMessages(rawMessages) {
  const enriched = [];

  for (const msg of rawMessages) {
    const body = (msg.body || "").trim();

    if (msg.hasQuotedMsg) {
      try {
        const quoted = await msg.getQuotedMessage();
        if (quoted?.fromMe) continue;
      } catch {
        /* analyse malgré l'échec de lecture de la citation */
      }
    }

    const authorPhone = await resolveUserPhone(msg);
    const analysis = analyzeMessage(msg, body, authorPhone);

    if (!analysis.relevant) continue;

    let authorName = resolveAuthorDisplay(authorPhone);
    try {
      const contact = await msg.getContact();
      if (contact?.pushname) {
        authorName = contact.pushname;
      } else if (contact?.name) {
        authorName = contact.name;
      }
    } catch {
      /* garde resolveAuthorDisplay */
    }

    enriched.push({
      message: msg,
      body,
      authorPhone,
      authorName,
      analysis,
    });
  }

  enriched.sort(
    (a, b) => (a.message.timestamp || 0) - (b.message.timestamp || 0)
  );

  const deduped = [];
  for (const item of enriched) {
    const prev = deduped[deduped.length - 1];
    const normBody = normalizeBodyForCompare(item.body);
    if (
      prev &&
      prev.authorPhone === item.authorPhone &&
      normalizeBodyForCompare(prev.body) === normBody
    ) {
      console.log("[catchup] Doublon ignoré — même admin, même texte");
      continue;
    }
    deduped.push(item);
  }

  deduped.sort((a, b) => b.analysis.score - a.analysis.score);
  return deduped;
}

function buildCatchUpReport(missedMessages) {
  return messages.catchUpReport(missedMessages, {
    truncateText,
    maxItems: MAX_REPORT_ITEMS,
  });
}

function resolveSinceTimestamp(state) {
  if (state.lastMessageProcessedAt) {
    return new Date(state.lastMessageProcessedAt).getTime();
  }

  if (state.disconnectedAt) {
    return new Date(state.disconnectedAt).getTime();
  }

  if (state.lastConnectedAt) {
    return new Date(state.lastConnectedAt).getTime();
  }

  return Date.now() - FIRST_BOOT_LOOKBACK_MS;
}

function randomResponseDelay() {
  const range = RESPONSE_DELAY_MAX_MS - RESPONSE_DELAY_MIN_MS;
  return RESPONSE_DELAY_MIN_MS + Math.floor(Math.random() * (range + 1));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Met à jour l'horodatage du dernier message groupe traité (sauvegarde différée).
 */
function markGroupMessageProcessed(timestampMs) {
  const iso = new Date(timestampMs).toISOString();
  scheduleSave({ lastMessageProcessedAt: iso });
}

function markDisconnected() {
  const now = new Date().toISOString();
  saveStateImmediate({
    wasDisconnected: true,
    disconnectedAt: now,
  });
  console.warn("[catchup] Coupure réseau enregistrée — reprise prévue à la reconnexion.");
}

function shouldRunCatchUp(firstBoot) {
  return !firstBoot;
}

function getPrimaryAdminDmId() {
  if (!DELEGATE_PHONE) return null;
  return `${String(DELEGATE_PHONE).replace(/\D/g, "")}@c.us`;
}

/**
 * Lance la reprise après reconnexion — rapport envoyé en DM à l'admin principal uniquement.
 */
async function runCatchUp(client) {
  if (!CLASS_GROUP_ID) {
    console.warn("[catchup] Ignoré — CLASS_GROUP_ID non configuré.");
    return;
  }

  const firstBoot = isFirstBoot();
  const state = loadState();

  if (!shouldRunCatchUp(firstBoot)) {
    saveStateImmediate({
      lastConnectedAt: new Date().toISOString(),
      wasDisconnected: false,
    });
    console.log("[catchup] Premier démarrage — pas de reprise.");
    return;
  }

  console.log("[catchup] Attente synchronisation WhatsApp…");
  await sleep(CATCHUP_SYNC_DELAY_MS);

  const sinceTs = resolveSinceTimestamp(state);
  console.log(
    `[catchup] Analyse des messages depuis ${new Date(sinceTs).toISOString()}…`
  );

  let reportText;

  try {
    const raw = await fetchMissedMessages(client, CLASS_GROUP_ID, sinceTs);
    const relevant = await enrichMissedMessages(raw);

    if (relevant.length === 0) {
      reportText = messages.catchUpEmpty();
    } else {
      reportText = buildCatchUpReport(relevant);
    }
  } catch (err) {
    console.error("[catchup] Erreur lors de la reprise :", err.message);
    reportText = messages.catchUpError();
  }

  const adminDmId = getPrimaryAdminDmId();
  if (!adminDmId) {
    console.warn(
      "[catchup] DELEGATE_PHONE non configuré — rapport non envoyé (groupe non pollué)."
    );
    const now = new Date().toISOString();
    saveStateImmediate({
      lastConnectedAt: now,
      wasDisconnected: false,
      disconnectedAt: null,
    });
    return;
  }

  try {
    await sleep(randomResponseDelay());
    await client.sendMessage(adminDmId, reportText);
    trackBotMessageSent();
    console.log(
      `[catchup] Rapport de reprise envoyé en privé à l'admin principal (${DELEGATE_PHONE}).`
    );
  } catch (err) {
    console.error("[catchup] Envoi DM admin échoué :", err.message);
  }

  const now = new Date().toISOString();
  saveStateImmediate({
    lastConnectedAt: now,
    wasDisconnected: false,
    disconnectedAt: null,
  });
}

module.exports = {
  loadState,
  saveState: saveStateImmediate,
  scheduleSave,
  markGroupMessageProcessed,
  markDisconnected,
  runCatchUp,
  analyzeMessage,
  fetchMissedMessages,
  buildCatchUpReport,
  isFirstBoot,
  suggestKey,
  normalizeBodyForCompare,
};
