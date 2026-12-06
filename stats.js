/**
 * Tracking statistiques bot → table Supabase bot_stats (RPC atomiques).
 * Fire-and-forget côté appelant — les erreurs sont loguées, jamais propagées.
 */

const { supabase } = require("./config");

const VALID_COLUMNS = new Set([
  "total_commands",
  "total_messages_sent",
  "media_saved",
]);

/**
 * Incrémente une colonne de bot_stats via RPC increment_bot_stat.
 * @param {"total_commands"|"total_messages_sent"|"media_saved"} colonne
 */
async function incrementerStat(colonne) {
  if (!VALID_COLUMNS.has(colonne)) {
    console.warn(`[stats] Colonne invalide : ${colonne}`);
    return;
  }

  try {
    const { error } = await supabase.rpc("increment_bot_stat", {
      stat_column: colonne,
    });
    if (error) {
      console.warn(`[stats] increment_bot_stat(${colonne}) :`, error.message);
    }
  } catch (err) {
    console.warn(`[stats] increment_bot_stat(${colonne}) :`, err.message);
  }
}

/**
 * Met à jour le nombre de groupes WhatsApp actifs (singleton).
 * @param {number} count
 */
async function setActiveGroups(count) {
  try {
    const { error } = await supabase.rpc("set_active_groups", { count });
    if (error) {
      console.warn("[stats] set_active_groups :", error.message);
    }
  } catch (err) {
    console.warn("[stats] set_active_groups :", err.message);
  }
}

/** Incrémente total_messages_sent après un envoi réussi (fire-and-forget). */
function trackBotMessageSent() {
  incrementerStat("total_messages_sent").catch(() => {});
}

module.exports = {
  incrementerStat,
  setActiveGroups,
  trackBotMessageSent,
};
