/**
 * Mode Quiz — logique pure (parsing, normalisation, masquage).
 *
 * Convention de stockage : les quiz vivent dans class_infos avec une clé
 * préfixée `quiz_` (ex. quiz_bdd_1). Le champ contenu contient
 * `question ;; réponse` — séparateur robuste ` ;; ` (DERNIÈRE occurrence
 * de ";;" prise en compte, la question peut donc contenir des ";").
 *
 * Création côté WhatsApp (admins) :
 *   !garder quiz_bdd_1 Quelle commande SQL supprime une table ? ;; DROP TABLE
 */

const QUIZ_PREFIX = "quiz_";
const QUIZ_SEPARATOR = ";;";
const QUIZ_DURATION_MS = 60 * 1000;

/** true si la clé désigne un quiz (préfixe quiz_). */
function isQuizKey(key) {
  return typeof key === "string" && key.startsWith(QUIZ_PREFIX);
}

/** Tag court d'un quiz (quiz_bdd_1 → bdd_1). */
function quizTagFromKey(key) {
  return isQuizKey(key) ? key.slice(QUIZ_PREFIX.length) : String(key || "");
}

/** Clé complète depuis un tag utilisateur (bdd_1 ou quiz_bdd_1 → quiz_bdd_1). */
function quizKeyFromTag(tag) {
  const cleaned = String(tag || "").trim().toLowerCase();
  return isQuizKey(cleaned) ? cleaned : `${QUIZ_PREFIX}${cleaned}`;
}

/**
 * Découpe un contenu `question ;; réponse` sur la DERNIÈRE occurrence du
 * séparateur ";;". Sans séparateur : answer = null (quiz mal formé).
 */
function parseQuizContent(content) {
  const text = String(content || "");
  const idx = text.lastIndexOf(QUIZ_SEPARATOR);

  if (idx < 0) {
    return { question: text.trim(), answer: null };
  }

  const question = text.slice(0, idx).trim();
  const answer = text.slice(idx + QUIZ_SEPARATOR.length).trim();
  return { question, answer: answer || null };
}

/**
 * Normalise une réponse pour comparaison : minuscules, accents supprimés,
 * espaces compactés, ponctuation finale ignorée.
 */
function normalizeQuizAnswer(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?…;:,]+$/g, "")
    .trim();
}

/** Compare une tentative à la réponse attendue (après normalisation). */
function isCorrectAnswer(attempt, expected) {
  const normalizedExpected = normalizeQuizAnswer(expected);
  if (!normalizedExpected) return false;
  return normalizeQuizAnswer(attempt) === normalizedExpected;
}

module.exports = {
  QUIZ_PREFIX,
  QUIZ_SEPARATOR,
  QUIZ_DURATION_MS,
  isQuizKey,
  quizTagFromKey,
  quizKeyFromTag,
  parseQuizContent,
  normalizeQuizAnswer,
  isCorrectAnswer,
};
