/**
 * Résumé contextuel après reconnexion / coupure réseau.
 * v3 : propulsé par Llama (Groq) — Gemini n'est plus utilisé.
 */

const { CLASS_GROUP_ID, resolveAuthorDisplay, LLM_ENABLED } = require("./config");
const { loadState, isFirstBoot } = require("./catchup");
const messages = require("./messages");
const { trackBotMessageSent } = require("./stats");
const { appelGroq } = require("./modules/brain");

const FETCH_LIMIT = 50;
const SYNC_DELAY_MS = 5000;
/** Coupure minimale avant publication d'un résumé IA — évite le spam du groupe sur un simple restart PM2. */
const MIN_DISCONNECT_FOR_SUMMARY_MS = 15 * 60 * 1000;

const SYSTEM_PROMPT =
  "Tu es l'assistant de cette classe universitaire. Analyse ces messages manqués et fais un résumé ultra-concis en 3 puces maximum (titre en gras avec *astérisques* + résumé d'une phrase). Format WhatsApp natif uniquement : *gras*, _italique_, listes « - ». Pas d'ASCII art, pas de blocs ```. Reste purement factuel sur les devoirs, TP, examens ou infos profs. Ne mets pas de fioritures ni de salutations.";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizePhone(contactId) {
  if (!contactId) return "";
  return contactId.replace(/@c\.us$|@g\.us$|@lid$/, "").replace(/\D/g, "");
}

async function resolveAuthorLabel(message) {
  try {
    const contact = await message.getContact();
    if (contact?.pushname) return contact.pushname;
    if (contact?.name) return contact.name;
  } catch {
    /* fallback */
  }

  const phone = normalizePhone(message.author || message.from);
  return resolveAuthorDisplay(phone) || "Membre";
}

/**
 * Formate l'historique : "Auteur: Message" (sans messages du bot).
 */
async function buildHistoryBlock(rawMessages, sinceMs) {
  const lines = [];

  for (const msg of rawMessages) {
    if (msg.fromMe) continue;

    const ts = (msg.timestamp || 0) * 1000;
    if (sinceMs && ts <= sinceMs) continue;

    const body = (msg.body || "").trim();
    if (!body) continue;

    const author = await resolveAuthorLabel(msg);
    lines.push(`${author}: ${body.replace(/\s+/g, " ")}`);
  }

  return lines.join("\n");
}

async function callLlama(historyText) {
  if (!LLM_ENABLED) {
    throw new Error("Aucun fournisseur LLM disponible");
  }

  const text = await appelGroq(
    [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: `Voici les messages de la classe pendant mon absence :\n\n${historyText}`,
      },
    ],
    undefined,
    { maxTokens: 400, temperature: 0.4 }
  );

  console.log("[sync] Résumé généré via Groq/Llama");
  return text;
}

function resolveSinceMs(state) {
  if (state.lastMessageProcessedAt) {
    return new Date(state.lastMessageProcessedAt).getTime();
  }
  if (state.disconnectedAt) {
    return new Date(state.disconnectedAt).getTime();
  }
  if (state.lastConnectedAt) {
    return new Date(state.lastConnectedAt).getTime();
  }
  return null;
}

/**
 * Après reconnexion : résumé IA publié dans le groupe de classe.
 */
async function runGeminiReconnectionSummary(client) {
  if (!CLASS_GROUP_ID) {
    console.warn("[gemini] CLASS_GROUP_ID absent — résumé IA ignoré.");
    return;
  }

  if (!LLM_ENABLED) {
    console.warn("[sync] Aucun LLM disponible — résumé IA désactivé.");
    return;
  }

  if (isFirstBoot()) {
    console.log("[gemini] Premier démarrage — pas de résumé IA.");
    return;
  }

  const state = loadState();
  if (!state.wasDisconnected && state.lastConnectedAt) {
    console.log("[gemini] Redémarrage sans coupure — résumé IA ignoré.");
    return;
  }

  // Seuil anti-spam : pas de résumé pour une micro-coupure (crash/restart rapide).
  if (!state.disconnectedAt) {
    console.log(
      "[gemini] Horodatage de coupure absent — résumé IA ignoré (seuil 15 min non vérifiable)."
    );
    return;
  }

  const downtimeMs = Date.now() - new Date(state.disconnectedAt).getTime();
  if (!Number.isFinite(downtimeMs) || downtimeMs < MIN_DISCONNECT_FOR_SUMMARY_MS) {
    const downtimeSec = Math.max(0, Math.round(downtimeMs / 1000));
    console.log(
      `[gemini] Coupure de ${downtimeSec}s (< 15 min) — résumé IA ignoré.`
    );
    return;
  }

  console.log("[gemini] Attente synchronisation avant analyse…");
  await sleep(SYNC_DELAY_MS);

  let historyText;

  try {
    const chat = await client.getChatById(CLASS_GROUP_ID);
    const fetched = await chat.fetchMessages({ limit: FETCH_LIMIT });
    const sinceMs = resolveSinceMs(state);
    historyText = await buildHistoryBlock(fetched, sinceMs);
  } catch (err) {
    console.error("[gemini] Récupération historique :", err.message);
    return;
  }

  if (!historyText || historyText.length < 20) {
    console.log("[gemini] Historique vide ou trop court — pas de publication.");
    return;
  }

  let summary;

  try {
    summary = await callLlama(historyText);
  } catch (err) {
    console.error("[sync] API surchargée ou erreur :", err.message);
    return;
  }

  const text = messages.geminiSyncSummary(summary);

  try {
    await client.sendMessage(CLASS_GROUP_ID, text);
    trackBotMessageSent();
    console.log("[gemini] Résumé [SYNCHRONISATION IA] publié dans le groupe.");
  } catch (err) {
    console.error("[gemini] Envoi groupe échoué :", err.message);
  }
}

module.exports = {
  runGeminiReconnectionSummary,
  buildHistoryBlock,
};
