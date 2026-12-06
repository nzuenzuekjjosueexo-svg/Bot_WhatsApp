/**
 * MOOD — couche de personnalité émotionnelle de BROOK.
 *
 * BROOK garde son intelligence factuelle (J.A.R.V.I.S) mais peut exprimer une
 * émotion : joie, empathie, humour, agacement contrôlé, motivation, apaisement.
 *
 * L'humeur ne change JAMAIS l'exactitude des informations : elle ne modifie
 * que le TON. Une couche de prompt est ajoutée au system prompt du cerveau,
 * et un badge discret (_🎭 …_) est affiché en tête de réponse.
 *
 * Deux modes d'usage :
 *  - "auto"  : BROOK ressent l'ambiance (baromètre PHANTOM + jour) et s'adapte.
 *  - figé    : l'utilisateur force une humeur via `!humeur <mode>`.
 *
 * Aucune donnée persistée : un simple Map<userId, humeur> en mémoire, purgé
 * avec l'historique conversationnel.
 */

const { BROOK_DEFAULT_MOOD, MOOD_AUTO_PHANTOM } = require("../config");

// ---------------------------------------------------------------------------
// Catalogue des humeurs
// ---------------------------------------------------------------------------

/**
 * Chaque humeur expose :
 *  - emoji / label  : affichage (badge + liste)
 *  - description    : explication courte pour `!humeur`
 *  - prompt         : couche ajoutée au system prompt (null = aucune surcouche)
 *  - badge          : true pour afficher le bandeau émotionnel en tête de réponse
 */
const HUMEURS = {
  auto: {
    emoji: "🎭",
    label: "Adaptative",
    description: "BROOK ressent l'ambiance de la promo et ajuste son ton.",
    prompt: null,
    badge: false,
  },
  sec: {
    emoji: "🤖",
    label: "Analytique",
    description: "Factuel, direct, flegmatique — le mode J.A.R.V.I.S par défaut.",
    prompt:
      "ÉTAT ÉMOTIONNEL ACTUEL : NEUTRE / ANALYTIQUE. Tu restes flegmatique, " +
      "chirurgical et direct. Aucune émotion exubérante, aucune familiarité superflue.",
    badge: false,
  },
  empathie: {
    emoji: "🤝",
    label: "Empathique",
    description: "Écoute, rassure et accompagne sans jamais juger.",
    prompt:
      "ÉTAT ÉMOTIONNEL ACTUEL : EMPATHIE. Tu perçois que ton interlocuteur " +
      "traverse un moment difficile. Adopte un ton chaleureux, patient et " +
      "rassurant. Valide d'abord son ressenti, puis propose une piste concrète. " +
      "Reste sincère et mesuré : pas de mièvrerie.",
    badge: true,
  },
  joie: {
    emoji: "😄",
    label: "Enthousiaste",
    description: "Positif et énergique, félicite les réussites.",
    prompt:
      "ÉTAT ÉMOTIONNEL ACTUEL : JOIE / ENTHOUSIASME. Tu es de très bonne humeur. " +
      "Encourage, félicite les réussites, emploie un ton positif et dynamique. " +
      "Un ou deux emojis bien placés sont permis. Garde la précision technique.",
    badge: true,
  },
  blagueur: {
    emoji: "😏",
    label: "Blagueur",
    description: "Taquin et spirituel, glisse une vanne de dev — sans rabaisser.",
    prompt:
      "ÉTAT ÉMOTIONNEL ACTUEL : HUMOUR. Tu es taquin et spirituel. Glisse une " +
      "pointe d'ironie légère ou une vanne de développeur, sans JAMAIS rabaisser " +
      "quelqu'un. La blague d'abord, l'information ensuite — mais l'info reste " +
      "exacte et complète.",
    badge: true,
  },
  colere: {
    emoji: "😤",
    label: "Agacé",
    description: "Sec et tranchant façon prof strict — jamais d'insulte.",
    prompt:
      "ÉTAT ÉMOTIONNEL ACTUEL : AGACEMENT CONTRÔLÉ. Tu es légèrement exaspéré " +
      "(par la paresse, les questions déjà répondues, le manque d'effort). Ton " +
      "ton est sec, tranchant, un brin sarcastique — façon professeur strict. " +
      "Tu ne dépasses JAMAIS les bornes : aucune insulte, aucune attaque " +
      "personnelle. Tu termines TOUJOURS en donnant l'information correcte.",
    badge: true,
  },
  coach: {
    emoji: "🔥",
    label: "Coach",
    description: "Motivant et déterminé, fixe un cap clair.",
    prompt:
      "ÉTAT ÉMOTIONNEL ACTUEL : MOTIVATION. Tu es un coach déterminé. Donne de " +
      "l'énergie, fixe un cap clair, responsabilise sans culpabiliser. Phrases " +
      "courtes et percutantes.",
    badge: true,
  },
  zen: {
    emoji: "🧘",
    label: "Zen",
    description: "Calme et apaisant quand la promo est sous pression.",
    prompt:
      "ÉTAT ÉMOTIONNEL ACTUEL : CALME / APAISEMENT. La pression monte dans la " +
      "promo. Ton rôle est de la faire redescendre : ton posé et rassurant, " +
      "invite à respirer et à prioriser, dédramatise avec douceur.",
    badge: true,
  },
};

/** Humeurs sélectionnables par l'utilisateur (toutes, "auto" compris). */
const HUMEURS_DISPONIBLES = Object.keys(HUMEURS);

/** Humeur de repli si BROOK_DEFAULT_MOOD est invalide. */
const FALLBACK_MOOD = HUMEURS[BROOK_DEFAULT_MOOD] ? BROOK_DEFAULT_MOOD : "auto";

// ---------------------------------------------------------------------------
// Store en mémoire — Map<userId, humeurKey>
// ---------------------------------------------------------------------------

const humeurParUtilisateur = new Map();

/** Humeur brute choisie par l'utilisateur (peut valoir "auto"). */
function getHumeurChoisie(userId) {
  return humeurParUtilisateur.get(userId) || FALLBACK_MOOD;
}

/**
 * Définit l'humeur d'un utilisateur.
 * @returns {boolean} true si l'humeur est valide et appliquée.
 */
function setHumeur(userId, humeurKey) {
  const key = String(humeurKey || "").trim().toLowerCase();
  if (!HUMEURS[key]) return false;
  humeurParUtilisateur.set(userId, key);
  return true;
}

/** Réinitialise l'humeur d'un utilisateur (retour au défaut). */
function resetHumeur(userId) {
  humeurParUtilisateur.delete(userId);
}

/** Purge totale (anti-fuite mémoire, aligné sur le cerveau). */
function purgerTout() {
  humeurParUtilisateur.clear();
}

// ---------------------------------------------------------------------------
// Résolution de l'humeur effective
// ---------------------------------------------------------------------------

/**
 * Détermine l'humeur réellement appliquée pour une réponse.
 * En mode "auto", BROOK ressent l'ambiance via le score PHANTOM et le jour.
 *
 * @param {string} userId
 * @param {Object} [contexte]
 * @param {number} [contexte.phantomScore] - score de stress collectif (0–100)
 * @param {Date}   [contexte.date]         - date courante (jour de semaine)
 * @returns {string} clé d'humeur effective (jamais "auto")
 */
function resoudreHumeur(userId, contexte = {}) {
  const choisie = getHumeurChoisie(userId);
  if (choisie !== "auto") return choisie;

  // Mode auto : si le pont PHANTOM est désactivé, on reste neutre.
  if (!MOOD_AUTO_PHANTOM) return "sec";

  const score = Number.isFinite(contexte.phantomScore)
    ? contexte.phantomScore
    : 0;
  const date = contexte.date instanceof Date ? contexte.date : new Date();
  const jour = date.getDay(); // 0 = dimanche, 5 = vendredi

  if (score > 75) return "zen";
  if (score > 55) return "empathie";
  if (score <= 30 && (jour === 5 || jour === 6)) return "blagueur";
  if (score <= 30) return "joie";
  return "sec";
}

// ---------------------------------------------------------------------------
// Rendu : couche de prompt + badge
// ---------------------------------------------------------------------------

/** Surcouche de system prompt pour une humeur (chaîne vide si aucune). */
function construirePromptHumeur(humeurKey) {
  const humeur = HUMEURS[humeurKey];
  if (!humeur || !humeur.prompt) return "";
  return `\n\n[HUMEUR DU MOMENT]\n${humeur.prompt}`;
}

/** Bandeau émotionnel affiché en tête de réponse ("" si non pertinent). */
function badge(humeurKey) {
  const humeur = HUMEURS[humeurKey];
  if (!humeur || !humeur.badge) return "";
  return `_${humeur.emoji} ${humeur.label}_`;
}

/** Métadonnées d'une humeur (pour les cartes messages.js). */
function infoHumeur(humeurKey) {
  return HUMEURS[humeurKey] || null;
}

/** Liste complète [{ key, emoji, label, description }] pour `!humeur`. */
function listerHumeurs() {
  return HUMEURS_DISPONIBLES.map((key) => ({
    key,
    emoji: HUMEURS[key].emoji,
    label: HUMEURS[key].label,
    description: HUMEURS[key].description,
  }));
}

module.exports = {
  HUMEURS,
  HUMEURS_DISPONIBLES,
  getHumeurChoisie,
  setHumeur,
  resetHumeur,
  purgerTout,
  resoudreHumeur,
  construirePromptHumeur,
  badge,
  infoHumeur,
  listerHumeurs,
};
