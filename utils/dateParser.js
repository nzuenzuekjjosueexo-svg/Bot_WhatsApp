/**
 * Extraction et normalisation des dates depuis un texte libre.
 * Formats reconnus : DD/MM, DD/MM/YYYY, DD-MM, DD.MM
 *
 * Logique pure (sans dépendance externe) — réutilisée par le cron de rappels.
 */

/** Dates au format DD/MM, DD-MM, DD.MM (année optionnelle sur 4 chiffres). */
const DATE_REGEX = /(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{4}))?/g;

/**
 * Extrait et normalise les dates contenues dans un texte.
 * @param {string} texte - texte libre à analyser
 * @returns {Array<{ date: Date, label: string, joursRestants: number }>}
 */
function extraireDate(texte) {
  const resultats = [];
  if (!texte) return resultats;

  const regex = new RegExp(DATE_REGEX);
  let match;

  while ((match = regex.exec(texte)) !== null) {
    const jour = parseInt(match[1], 10);
    const mois = parseInt(match[2], 10) - 1; // JS : mois indexé sur 0
    const annee = match[3] ? parseInt(match[3], 10) : new Date().getFullYear();

    // Filtre des combinaisons impossibles (ex: 45/13).
    if (jour < 1 || jour > 31 || mois < 0 || mois > 11) continue;

    const date = new Date(annee, mois, jour);
    // Rejette les dates « roulées » par JS (ex: 31/02 → 03/03).
    if (date.getDate() !== jour || date.getMonth() !== mois) continue;

    const maintenant = new Date();
    const diffMs = date - maintenant;
    const joursRestants = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    // Ignore les dates de plus de 30 jours dans le passé.
    if (joursRestants < -30) continue;

    resultats.push({
      date,
      label: `${String(jour).padStart(2, "0")}/${String(mois + 1).padStart(2, "0")}/${annee}`,
      joursRestants,
    });
  }

  return resultats;
}

module.exports = { extraireDate };
