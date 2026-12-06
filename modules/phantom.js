/**
 * PHANTOM — baromètre émotionnel collectif (Section 9).
 *
 * Écoute passive des patterns du groupe (fréquence, mots de stress, activité
 * nocturne). AUCUN message n'est stocké : seules des métriques agrégées,
 * réinitialisées chaque lundi, sont conservées en mémoire.
 */

const { CRON_TIMEZONE } = require("../config");
const messages = require("../messages");

// Métriques en mémoire — zéro message stocké.
let phantomMetrics = {
  messageCount: 0,
  nightMessages: 0,
  stressKeywordHits: 0,
  panicKeywordHits: 0,
  questionsCount: 0,
};

const STRESS_KEYWORDS = [
  "exam",
  "tp",
  "rendu",
  "partiel",
  "je comprends pas",
  "j'ai raté",
  "c'est dur",
  "impossible",
  "deadline",
  "demain",
  "urgent",
  "contrôle",
  "interro",
  "ds",
];

const PANIC_KEYWORDS = [
  "je suis perdu",
  "j'abandonne",
  "j'ai pas compris",
  "nuit blanche",
  "je vais rater",
  "sos",
  "au secours",
  "je comprends rien",
  "je lâche",
];

/**
 * Analyse passive d'un message de groupe. Ne stocke aucun contenu.
 * @param {Object} message - message whatsapp-web.js
 */
function analyserMessage(message) {
  const texte = (message.body || "").toLowerCase();

  const heureLibreville = new Date().toLocaleString("fr-FR", {
    timeZone: CRON_TIMEZONE,
    hour: "numeric",
    hour12: false,
  });
  const heure = parseInt(heureLibreville, 10);

  phantomMetrics.messageCount++;

  // Message nocturne (22h → 5h).
  if (heure >= 22 || heure <= 5) {
    phantomMetrics.nightMessages++;
  }

  if (STRESS_KEYWORDS.some((mot) => texte.includes(mot))) {
    phantomMetrics.stressKeywordHits++;
  }

  if (PANIC_KEYWORDS.some((mot) => texte.includes(mot))) {
    phantomMetrics.panicKeywordHits++;
  }

  if (texte.trim().endsWith("?")) {
    phantomMetrics.questionsCount++;
  }
}

/** Calcule le score de stress collectif (0–100) + niveau et conseil. */
function calculerScore() {
  const score = Math.min(
    Math.min(phantomMetrics.stressKeywordHits * 8, 40) +
      Math.min(phantomMetrics.panicKeywordHits * 15, 30) +
      Math.min(phantomMetrics.nightMessages * 5, 20) +
      Math.min(phantomMetrics.questionsCount * 2, 10),
    100
  );

  let niveau;
  let emoji;
  if (score <= 30) {
    niveau = "Calme";
    emoji = "🟢";
  } else if (score <= 55) {
    niveau = "Légère tension";
    emoji = "🟡";
  } else if (score <= 75) {
    niveau = "Semaine chargée";
    emoji = "🟠";
  } else {
    niveau = "Surcharge critique";
    emoji = "🔴";
  }

  let conseil;
  if (score <= 30) {
    conseil = "La promo est en forme. Continuez comme ça.";
  } else if (score <= 55) {
    conseil = "Un peu de pression cette semaine. Restez organisés.";
  } else if (score <= 75) {
    conseil = "La charge est élevée. Pensez aux révisions groupées.";
  } else {
    conseil =
      "Semaine très difficile détectée. Prenez soin de vous. BROOK est là 24h/24.";
  }

  return { score, niveau, emoji, conseil };
}

/** Copie en lecture seule des métriques courantes. */
function getMetrics() {
  return { ...phantomMetrics };
}

/** Réinitialise les métriques (appel hebdomadaire après publication). */
function resetMetrics() {
  phantomMetrics = {
    messageCount: 0,
    nightMessages: 0,
    stressKeywordHits: 0,
    panicKeywordHits: 0,
    questionsCount: 0,
  };
}

/**
 * Commande !vibe — aperçu instantané du baromètre.
 * @param {Object} message
 * @param {Function} [replyFn] - défaut : message.reply
 */
async function afficherVibe(message, replyFn) {
  const { score, niveau, emoji, conseil } = calculerScore();
  const envoyer = replyFn || ((t) => message.reply(messages.formaterPourWhatsApp(t)));

  await envoyer(messages.phantomVibe({ score, niveau, emoji, conseil }));
}

/** Construit le texte du rapport hebdomadaire (lundi 8h). */
function genererRapportHebdo() {
  const { score, niveau, emoji, conseil } = calculerScore();
  const m = phantomMetrics;
  const dateLabel = new Date().toLocaleDateString("fr-FR");

  const rapport = messages.phantomRapportHebdo({
    score,
    niveau,
    emoji,
    conseil,
    metrics: m,
    dateLabel,
  });

  return { rapport, score, niveau, emoji, conseil };
}

/** Construit le texte de l'alerte DM admin (score ≥ seuil). */
function genererAlerte(score, seuil) {
  return messages.phantomAlerte({
    score,
    seuil,
    detecteLe: new Date().toLocaleString("fr-FR", { timeZone: CRON_TIMEZONE }),
  });
}

module.exports = {
  STRESS_KEYWORDS,
  PANIC_KEYWORDS,
  analyserMessage,
  calculerScore,
  getMetrics,
  resetMetrics,
  afficherVibe,
  genererRapportHebdo,
  genererAlerte,
};
