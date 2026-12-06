/**
 * Rappels d'échéances — détection des dates JJ/MM ou JJ/MM/AAAA dans les
 * ressources class_infos et calcul de l'écart en jours calendaires.
 *
 * Logique pure (sans Supabase ni WhatsApp) pour rester testable :
 * le cron quotidien d'index.js appelle findUpcomingDeadlines(rows).
 */

/** Dates au format JJ/MM ou JJ/MM/AAAA (année à 2 ou 4 chiffres). */
const DATE_PATTERN = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g;

/** Écarts (en jours) qui déclenchent une alerte. */
const REMINDER_OFFSETS = [3, 1];

/**
 * Tolérance pour les dates JJ/MM sans année : si la date est passée de plus
 * de PAST_GRACE_DAYS jours, on la considère pour l'année suivante
 * (gestion du passage décembre → janvier).
 */
const PAST_GRACE_DAYS = 7;

/**
 * Jour calendaire courant ({ year, month, day }) ancré sur un fuseau horaire —
 * jamais sur l'heure UTC brute du serveur.
 */
function todayInTimezone(timezone, now = new Date()) {
  // "en-CA" produit un format ISO stable : AAAA-MM-JJ.
  const formatted = now.toLocaleDateString("en-CA", { timeZone: timezone });
  const [year, month, day] = formatted.split("-").map(Number);
  return { year, month, day };
}

/** Écart en jours calendaires entre deux jours { year, month, day }. */
function diffInCalendarDays(from, to) {
  const a = Date.UTC(from.year, from.month - 1, from.day);
  const b = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((b - a) / 86400000);
}

function normalizeYear(rawYear) {
  const year = Number(rawYear);
  return year < 100 ? 2000 + year : year;
}

/** Vérifie que JJ/MM/AAAA correspond à une date réelle (rejette 31/02, 45/13…). */
function isValidCalendarDate(day, month, year) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Extrait les échéances d'un contenu texte, relativement à un jour donné.
 * Retourne [{ day, month, year, dateLabel, daysLeft }] (dates valides uniquement).
 */
function extractDeadlinesFromContent(content, today) {
  const results = [];
  if (!content) return results;

  for (const match of String(content).matchAll(DATE_PATTERN)) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const hasExplicitYear = match[3] !== undefined;
    let year = hasExplicitYear ? normalizeYear(match[3]) : today.year;

    if (!isValidCalendarDate(day, month, year)) continue;

    if (!hasExplicitYear) {
      // JJ/MM passé de plus de ~7 jours → année suivante (décembre → janvier).
      const diff = diffInCalendarDays(today, { year, month, day });
      if (diff < -PAST_GRACE_DAYS) {
        year += 1;
      }
    }

    const daysLeft = diffInCalendarDays(today, { year, month, day });
    const dateLabel = `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}`;

    results.push({ day, month, year, dateLabel, daysLeft });
  }

  return results;
}

/**
 * Parcourt les lignes class_infos ([{ cle, contenu }]) et retourne les
 * échéances à J-3 ou J-1 : [{ cle, dateLabel, daysLeft }].
 * Dédoublonne par (clé, date). Les clés quiz_ sont exclues (leur contenu
 * question/réponse n'est pas une ressource d'agenda).
 */
function findUpcomingDeadlines(rows, { timezone, now } = {}) {
  const today = todayInTimezone(timezone, now);
  const items = [];
  const seen = new Set();

  for (const row of rows || []) {
    if (!row?.cle || String(row.cle).startsWith("quiz_")) continue;

    for (const deadline of extractDeadlinesFromContent(row.contenu, today)) {
      if (!REMINDER_OFFSETS.includes(deadline.daysLeft)) continue;

      const dedupeKey = `${row.cle}|${deadline.year}-${deadline.month}-${deadline.day}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      items.push({
        cle: row.cle,
        dateLabel: deadline.dateLabel,
        daysLeft: deadline.daysLeft,
      });
    }
  }

  // Les plus urgentes d'abord (J-1 avant J-3).
  items.sort((a, b) => a.daysLeft - b.daysLeft);
  return items;
}

module.exports = {
  todayInTimezone,
  diffInCalendarDays,
  extractDeadlinesFromContent,
  findUpcomingDeadlines,
};
