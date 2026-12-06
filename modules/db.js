/**
 * Accès Supabase centralisés pour BROOK v3 (Section 2 / 5 / 6 / 8 / 9).
 * Toutes les requêtes v3 (scoping, anti-doublon rappels, CORTEX, PHANTOM)
 * passent par ce module. Les modules métier n'écrivent jamais de SQL en dur.
 */

const { supabase, INFOS_TABLE, sanitizeIlikePattern } = require("../config");

// ---------------------------------------------------------------------------
// class_infos — ressources de classe (avec scoping public/privé v3)
// ---------------------------------------------------------------------------

/** Récupère une clé sans filtre de visibilité (usage interne autorisation). */
async function getCle(cle) {
  const { data, error } = await supabase
    .from(INFOS_TABLE)
    .select("*")
    .eq("cle", cle)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data || null;
}

/**
 * Récupère une clé visible par l'utilisateur : publique OU lui appartenant.
 * @param {string} cle
 * @param {string} numero - numéro brut de l'utilisateur (created_by)
 */
async function getCleScoped(cle, numero) {
  const { data, error } = await supabase
    .from(INFOS_TABLE)
    .select("*")
    .eq("cle", cle)
    .or(`is_public.eq.true,created_by.eq.${numero}`)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data || null;
}

/** Recherche floue ILIKE sur les clés PUBLIQUES uniquement. */
async function searchPublicFuzzy(cle) {
  const pattern = sanitizeIlikePattern(cle);
  const { data, error } = await supabase
    .from(INFOS_TABLE)
    .select("cle")
    .eq("is_public", true)
    .ilike("cle", `%${pattern}%`)
    .order("cle")
    .limit(10);
  if (error) throw new Error(error.message);
  return (data || []).map((row) => row.cle);
}

/** Insère ou met à jour une ressource (par clé). */
async function upsertInfo(cle, payload) {
  const existing = await getCle(cle);
  if (existing) {
    const { error } = await supabase
      .from(INFOS_TABLE)
      .update(payload)
      .eq("cle", cle);
    if (error) throw new Error(error.message);
    return { created: false };
  }
  const { error } = await supabase
    .from(INFOS_TABLE)
    .insert({ cle, ...payload });
  if (error) throw new Error(error.message);
  return { created: true };
}

/** Supprime une ressource par clé. */
async function deleteCle(cle) {
  const { error } = await supabase.from(INFOS_TABLE).delete().eq("cle", cle);
  if (error) throw new Error(error.message);
}

/** Liste les clés appartenant à un utilisateur (created_by = numero). */
async function getMesInfos(numero) {
  const { data, error } = await supabase
    .from(INFOS_TABLE)
    .select("cle, is_public, updated_at")
    .eq("created_by", numero)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

/** Toutes les ressources publiques (pour le cron de rappels). */
async function getAllRessourcesPubliques() {
  const { data, error } = await supabase
    .from(INFOS_TABLE)
    .select("id, cle, contenu, is_public")
    .eq("is_public", true);
  if (error) throw new Error(error.message);
  // Champ `valeur` exposé pour coller à la spec (ressource.valeur).
  return (data || []).map((r) => ({ ...r, valeur: r.contenu }));
}

// ---------------------------------------------------------------------------
// rappels_envoyes — anti-doublon des rappels J-3 / J-1
// ---------------------------------------------------------------------------

/** Vrai si un rappel (evenementId, type) a déjà été envoyé. */
async function rappelDejaEnvoye(evenementId, typeRappel) {
  const { data, error } = await supabase
    .from("rappels_envoyes")
    .select("id")
    .eq("evenement_id", String(evenementId))
    .eq("type_rappel", typeRappel)
    .maybeSingle();
  if (error) {
    console.warn("[db] rappelDejaEnvoye :", error.message);
    return false;
  }
  return Boolean(data);
}

/** Marque un rappel comme envoyé (UNIQUE empêche les doublons). */
async function marquerRappelEnvoye(evenementId, typeRappel) {
  const { error } = await supabase
    .from("rappels_envoyes")
    .insert({ evenement_id: String(evenementId), type_rappel: typeRappel });
  if (error && !/duplicate key/i.test(error.message)) {
    console.warn("[db] marquerRappelEnvoye :", error.message);
  }
}

// ---------------------------------------------------------------------------
// cours_cortex — mémoire sémantique des cours (Section 8)
// ---------------------------------------------------------------------------

async function compterCortex() {
  const { count, error } = await supabase
    .from("cours_cortex")
    .select("*", { count: "exact", head: true });
  if (error) {
    console.warn("[db] compterCortex :", error.message);
    return 0;
  }
  return count || 0;
}

async function insererCortex({ titre, contenu_indexable, resume, mots_cles, enregistre_par }) {
  const { error } = await supabase.from("cours_cortex").insert({
    titre,
    contenu_indexable,
    resume,
    mots_cles,
    enregistre_par,
  });
  if (error) throw new Error(error.message);
}

async function coursRecents(limit = 5) {
  const { data, error } = await supabase
    .from("cours_cortex")
    .select("titre, contenu_indexable, enregistre_le")
    .order("enregistre_le", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data || [];
}

async function listerCortex() {
  const { data, error } = await supabase
    .from("cours_cortex")
    .select("titre, enregistre_le")
    .order("enregistre_le", { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

// ---------------------------------------------------------------------------
// phantom_log — historique des scores hebdomadaires (Section 9)
// ---------------------------------------------------------------------------

async function enregistrerPhantom(payload) {
  const { error } = await supabase.from("phantom_log").insert(payload);
  if (error) throw new Error(error.message);
}

module.exports = {
  getCle,
  getCleScoped,
  searchPublicFuzzy,
  upsertInfo,
  deleteCle,
  getMesInfos,
  getAllRessourcesPubliques,
  rappelDejaEnvoye,
  marquerRappelEnvoye,
  compterCortex,
  insererCortex,
  coursRecents,
  listerCortex,
  enregistrerPhantom,
};
