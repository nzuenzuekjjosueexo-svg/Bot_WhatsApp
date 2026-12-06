/**
 * Vérifications d'autorisation centralisées (admins / propriétaire de ressource).
 * La liste des admins provient exclusivement de config.js (variable d'env ADMINS).
 */

const { ADMINS_LIST } = require("../config");

/** Normalise un identifiant WhatsApp en numéro brut (chiffres uniquement). */
function normaliserNumero(identifiant) {
  return String(identifiant || "")
    .replace(/@c\.us|@g\.us|@lid/g, "")
    .replace(/\D/g, "")
    .trim();
}

/**
 * Vérifie si un numéro WhatsApp fait partie de la liste des admins.
 * @param {string} from - identifiant de l'expéditeur (ex: "22901234567@c.us") ou numéro brut
 * @returns {boolean}
 */
function isAdmin(from) {
  const numero = normaliserNumero(from);
  if (!numero) return false;
  return ADMINS_LIST.includes(numero);
}

/**
 * Vérifie si un numéro est le propriétaire d'une ressource.
 * @param {string} from - identifiant de l'expéditeur ou numéro brut
 * @param {string} createdBy - valeur created_by stockée en base (numéro brut)
 * @returns {boolean}
 */
function isOwner(from, createdBy) {
  if (!createdBy) return false;
  return normaliserNumero(from) === normaliserNumero(createdBy);
}

module.exports = {
  isAdmin,
  isOwner,
  normaliserNumero,
};
