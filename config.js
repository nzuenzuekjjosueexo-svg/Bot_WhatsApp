/**
 * Configuration centralisée du bot WhatsApp.
 * Charge les variables d'environnement et initialise Supabase.
 */

require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");

const SUPABASE_URL = process.env.SUPABASE_URL;
// Rétro-compatibilité : on accepte l'ancien nom (SUPABASE_SERVICE_ROLE_KEY)
// comme le nouveau (SUPABASE_KEY) défini dans la spec v3.
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error(
    "Variables SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY (ou SUPABASE_KEY) manquantes. " +
      "Copie .env.example vers .env et renseigne les clés Supabase."
  );
}

/** Client Supabase côté serveur (contourne RLS — usage backend uniquement). */
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

/** Normalise un numéro : chiffres uniquement (format international sans +). */
function normalizeAdminPhone(value) {
  return String(value || "").replace(/\D/g, "");
}

/**
 * Numéros autorisés à utiliser !garder — depuis .env uniquement.
 * Spec v3 : variable ADMINS (format international sans +, séparés par virgule).
 * Rétro-compatibilité : ancien nom ADMIN_PHONES toujours accepté.
 */
const ADMIN_PHONES = (process.env.ADMINS || process.env.ADMIN_PHONES || "")
  .split(",")
  .map(normalizeAdminPhone)
  .filter(Boolean);

/** Alias spec v3 : liste centralisée des admins (utilisée par utils/auth.js). */
const ADMINS_LIST = ADMIN_PHONES;

/**
 * Admin principal (rapports catch-up + alertes PHANTOM en DM) — depuis .env.
 * Spec v3 : RELAY_ADMIN_NUMBER. Rétro-compatibilité : DELEGATE_PHONE.
 * À défaut : premier numéro de la liste des admins.
 */
const DELEGATE_PHONE =
  normalizeAdminPhone(
    process.env.RELAY_ADMIN_NUMBER || process.env.DELEGATE_PHONE
  ) ||
  ADMIN_PHONES[0] ||
  "";

/** Alias spec v3 : numéro relais admin (alertes PHANTOM, rapports). */
const RELAY_ADMIN_NUMBER = DELEGATE_PHONE;

if (ADMIN_PHONES.length === 0) {
  console.warn(
    "[config] ADMIN_PHONES vide — !garder et !admin seront inutilisables. " +
      "Ajoutez ADMIN_PHONES=numero1,numero2 dans .env (format international sans +)."
  );
}

/**
 * Noms affichables des auteurs (ex: "Alain (Chef de Classe)").
 * Spec v3 : stockés dans admins-names.json (gitignoré), jamais dans le code.
 * Rétro-compatibilité : ancien format ADMIN_DISPLAY_NAMES (.env) toujours lu.
 * Format JSON attendu : { "24105840952": "Josué (Créateur du Bot)", ... }
 */
const ADMIN_DISPLAY_NAMES = {};

for (const pair of (process.env.ADMIN_DISPLAY_NAMES || "").split(",")) {
  const sep = pair.indexOf(":");
  if (sep <= 0) continue;
  const phone = normalizeAdminPhone(pair.slice(0, sep));
  const name = pair.slice(sep + 1).trim();
  if (phone && name) ADMIN_DISPLAY_NAMES[phone] = name;
}

(function loadAdminNamesFile() {
  const file = path.join(__dirname, "admins-names.json");
  if (!fs.existsSync(file)) return;
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const [rawPhone, name] of Object.entries(data || {})) {
      const phone = normalizeAdminPhone(rawPhone);
      if (phone && name) ADMIN_DISPLAY_NAMES[phone] = String(name).trim();
    }
  } catch (err) {
    console.warn("[config] Lecture admins-names.json :", err.message);
  }
})();

/**
 * ID du groupe WhatsApp de classe (format : 120363xxxxx@g.us).
 * Renseigner dans .env — voir README pour l'obtenir.
 */
const CLASS_GROUP_ID = process.env.CLASS_GROUP_ID || "";

/**
 * Fuseau horaire des crons (synthèse hebdo, rappels, baromètre PHANTOM).
 * Spec v3 : TIMEZONE. Rétro-compatibilité : CRON_TIMEZONE.
 */
const CRON_TIMEZONE =
  process.env.TIMEZONE || process.env.CRON_TIMEZONE || "Africa/Libreville";

// ---------------------------------------------------------------------------
// Cerveau BROOK (Llama 3.x) — Section 7
// Deux fournisseurs possibles :
//   - "ollama" : Llama local (gratuit, sans clé, via Ollama sur la machine)
//   - "groq"   : API Groq cloud (rapide, nécessite GROQ_API_KEY)
// ---------------------------------------------------------------------------

/** Clé API Groq (https://console.groq.com/keys). Vide → Groq indisponible. */
const GROQ_API_KEY = process.env.GROQ_API_KEY || "";

/**
 * Fournisseur LLM. Par défaut : "groq" si une clé est fournie, sinon "ollama"
 * (Llama local). Forçable via LLM_PROVIDER=ollama|groq.
 */
const LLM_PROVIDER = (
  process.env.LLM_PROVIDER || (GROQ_API_KEY ? "groq" : "ollama")
).toLowerCase();

/** URL du serveur Ollama local. */
const OLLAMA_URL = (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(
  /\/+$/,
  ""
);

/** Modèle Ollama local (doit être installé : `ollama pull <modele>`). */
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3.2";

/** Durée pendant laquelle Ollama garde le modèle en RAM (réduit les démarrages à froid). */
const OLLAMA_KEEP_ALIVE = process.env.OLLAMA_KEEP_ALIVE || "30m";

/**
 * Modèle Groq principal. Le modèle « llama-3.2-90b-text-preview » de la spec
 * a été décommissionné chez Groq : on cible un modèle courant et configurable.
 */
const GROQ_MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

/** Modèle de repli Groq (quota dépassé / modèle indisponible). */
const GROQ_FALLBACK_MODEL =
  process.env.GROQ_FALLBACK_MODEL || "llama-3.1-8b-instant";

/** Cerveau actif si Ollama choisi, ou si Groq choisi avec une clé valide. */
const LLM_ENABLED = LLM_PROVIDER === "ollama" || Boolean(GROQ_API_KEY);

/** Nombre de tours de conversation conservés en mémoire par utilisateur. */
const BRAIN_MAX_HISTORY = parseInt(process.env.BRAIN_MAX_HISTORY, 10) || 8;

/** Mot-clé déclencheur du cerveau en groupe (insensible à la casse). */
const BRAIN_GROUP_TRIGGER = (process.env.BRAIN_GROUP_TRIGGER || "brook").trim();

/** En DM, le cerveau répond systématiquement (true) ou seulement si mentionné. */
const BRAIN_DM_ALWAYS = String(process.env.BRAIN_DM_ALWAYS || "true") === "true";

// ---------------------------------------------------------------------------
// Humeurs de BROOK — couche de personnalité émotionnelle (mood)
// ---------------------------------------------------------------------------

/** Humeur par défaut au démarrage : "auto" = BROOK s'adapte à l'ambiance. */
const BROOK_DEFAULT_MOOD = (process.env.BROOK_DEFAULT_MOOD || "auto")
  .trim()
  .toLowerCase();

/** Si true, l'humeur "auto" suit le baromètre PHANTOM (empathie/zen sous stress). */
const MOOD_AUTO_PHANTOM =
  String(process.env.MOOD_AUTO_PHANTOM || "true") === "true";

// ---------------------------------------------------------------------------
// Baromètre émotionnel PHANTOM — Section 9
// ---------------------------------------------------------------------------

/** Seuil de score de stress déclenchant une alerte DM à l'admin. */
const PHANTOM_STRESS_THRESHOLD =
  parseInt(process.env.PHANTOM_STRESS_THRESHOLD, 10) || 65;

/** Tags de légende déclenchant l'ingestion CORTEX d'un média. */
const CORTEX_TAGS = ["#cours", "#tp", "#poly", "#exam", "#td"];

/** Bucket Supabase Storage v3 pour les médias (Section 3). */
const BROOK_MEDIA_BUCKET = process.env.BROOK_MEDIA_BUCKET || "brook-medias";

/** Taille max des pièces jointes WhatsApp (~16 Mo). */
const MAX_MEDIA_BYTES = 16 * 1024 * 1024;

/** Mots-clés d'évaluation détectés par l'écoute globale. */
const EVALUATION_KEYWORDS = [
  "examen",
  "devoir",
  "tp",
  "contrôle",
  "controle",
  "partiel",
  "interro",
  "ds",
  "cc",
];

/** Anti-spam : délai minimum entre deux commandes par utilisateur (ms). */
const COOLDOWN_MS = 5000;

/** Anti-ban : délai aléatoire avant chaque réponse (ms). */
const RESPONSE_DELAY_MIN_MS = 1000;
const RESPONSE_DELAY_MAX_MS = 2500;

/**
 * Mode silencieux Brook (v1.1.2+) — opt-out via BROOK_MODE=false.
 * En groupe : erreurs → DM, modération → éphémère 7s, commandes ! inconnues ignorées.
 * Désactivé : réponses publiques en groupe (debug uniquement).
 */
const BROOK_MODE = process.env.BROOK_MODE !== "false";

/** Nom de la table Supabase pour les infos de classe. */
const INFOS_TABLE = "class_infos";

/**
 * Mots interdits pour !anonyme (insultes courantes — filtre basique).
 * Comparaison insensible à la casse et aux accents.
 */
const BAD_WORDS = [
  "connard",
  "connasse",
  "salope",
  "pute",
  "merde",
  "enculé",
  "encule",
  "fdp",
  "ntm",
  "nique",
  "batard",
  "bâtard",
  "crevard",
  "pédé",
  "pede",
  "taré",
  "tare",
  "debile",
  "débile",
  "abruti",
  "enfoiré",
  "enfoire",
  "salaud",
  "ordure",
  "foutre",
  "couille",
  "couilles",
  "barbiere",
];

/** Normalise pour comparaison (minuscules, sans accents). */
function normalizeForFilter(text) {
  return String(text)
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

/** Échappe les caractères spéciaux regex d'un mot. */
function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Regex pré-compilées avec limites de mots (\b) — évite les faux positifs
 * du type « hectare » / « tartare » qui contiennent « tare ».
 */
const BAD_WORD_PATTERNS = [
  ...new Set(BAD_WORDS.map((word) => normalizeForFilter(word))),
].map((word) => new RegExp(`\\b${escapeRegex(word)}\\b`, "i"));

/** Retourne true si le texte contient un mot interdit (mot entier uniquement). */
function containsBadWord(text) {
  const normalized = normalizeForFilter(text);
  return BAD_WORD_PATTERNS.some((pattern) => pattern.test(normalized));
}

/** Échappe les caractères spéciaux ILIKE (% et _) pour recherche Supabase. */
function sanitizeIlikePattern(input) {
  return String(input).replace(/[%_\\]/g, "");
}

/** null = pas encore testé ; true/false = colonnes média présentes en base. */
let mediaColumnsAvailable = null;

/**
 * Vérifie si media_mime / media_base64 existent (migration schema_migration_media.sql).
 */
async function checkMediaColumns() {
  if (mediaColumnsAvailable !== null) {
    return mediaColumnsAvailable;
  }

  const { error } = await supabase
    .from(INFOS_TABLE)
    .select("media_mime")
    .limit(1);

  mediaColumnsAvailable = !error;
  if (!mediaColumnsAvailable) {
    console.warn(
      "[schema] Colonnes media_mime / media_base64 absentes — " +
        "exécutez schema_migration_media.sql dans Supabase SQL Editor. " +
        "(!info texte OK ; pièces jointes désactivées jusqu'à migration.)"
    );
  }
  return mediaColumnsAvailable;
}

/** Bucket Supabase Storage (privé) pour les pièces jointes !garder / !info. */
const MEDIA_BUCKET = "class-media";

/** null = pas encore testé ; true/false = colonne media_path présente en base. */
let storageColumnAvailable = null;

/**
 * Vérifie si media_path existe (migration schema_migration_storage.sql).
 * Sans cette colonne, les médias restent stockés en base64 (ancien comportement).
 */
async function checkStorageColumns() {
  if (storageColumnAvailable !== null) {
    return storageColumnAvailable;
  }

  const { error } = await supabase
    .from(INFOS_TABLE)
    .select("media_path")
    .limit(1);

  storageColumnAvailable = !error;
  if (!storageColumnAvailable) {
    console.warn(
      "[schema] Colonne media_path absente — " +
        "exécutez schema_migration_storage.sql dans Supabase SQL Editor. " +
        "(Repli : médias stockés en base64 dans la table.)"
    );
  }
  return storageColumnAvailable;
}

/** null = pas encore testé ; true/false = colonnes de scoping v3 présentes. */
let scopeColumnsAvailable = null;

/**
 * Vérifie si les colonnes v3 (is_public / created_by) existent
 * (migration migration_v3.sql). Sans elles, le scoping public/privé est inactif.
 */
async function checkScopeColumns() {
  if (scopeColumnsAvailable !== null) {
    return scopeColumnsAvailable;
  }

  const { error } = await supabase
    .from(INFOS_TABLE)
    .select("is_public")
    .limit(1);

  scopeColumnsAvailable = !error;
  if (!scopeColumnsAvailable) {
    console.warn(
      "[schema] Colonne is_public absente — " +
        "exécutez migration_v3.sql dans Supabase SQL Editor. " +
        "(Scoping public/privé et rappels v3 désactivés jusqu'à migration.)"
    );
  }
  return scopeColumnsAvailable;
}

/** true = bucket prêt ; null = pas encore vérifié (échec → nouvelle tentative). */
let mediaBucketReady = null;

/**
 * Crée le bucket class-media s'il n'existe pas (ignore « already exists »).
 */
async function ensureMediaBucket() {
  if (mediaBucketReady === true) {
    return true;
  }

  try {
    const { error } = await supabase.storage.createBucket(MEDIA_BUCKET, {
      public: false,
    });

    if (error && !/already exists/i.test(error.message)) {
      console.warn(`[storage] Création bucket ${MEDIA_BUCKET} :`, error.message);
      return false;
    }

    mediaBucketReady = true;
    return true;
  } catch (err) {
    console.warn(`[storage] Création bucket ${MEDIA_BUCKET} :`, err.message);
    return false;
  }
}

/**
 * Résout un numéro de téléphone en nom affichable pour l'index.
 * Priorité : ADMIN_DISPLAY_NAMES → Délégué (si admin) → 4 derniers chiffres → Admin.
 */
function resolveAuthorDisplay(phone) {
  if (!phone) return "Admin";

  const normalized = String(phone).replace(/\D/g, "");
  if (!normalized) return "Admin";

  if (ADMIN_DISPLAY_NAMES[normalized]) {
    return ADMIN_DISPLAY_NAMES[normalized];
  }

  if (ADMIN_PHONES.includes(normalized)) {
    return "Délégué";
  }

  if (normalized.length >= 4) {
    return normalized.slice(-4);
  }

  return "Admin";
}

module.exports = {
  supabase,
  DELEGATE_PHONE,
  RELAY_ADMIN_NUMBER,
  ADMIN_PHONES,
  ADMINS_LIST,
  ADMIN_DISPLAY_NAMES,
  CLASS_GROUP_ID,
  CRON_TIMEZONE,
  MAX_MEDIA_BYTES,
  EVALUATION_KEYWORDS,
  COOLDOWN_MS,
  BROOK_MODE,
  RESPONSE_DELAY_MIN_MS,
  RESPONSE_DELAY_MAX_MS,
  INFOS_TABLE,
  MEDIA_BUCKET,
  BROOK_MEDIA_BUCKET,
  BAD_WORDS,
  // Cerveau BROOK (Llama : Ollama local ou Groq cloud)
  LLM_PROVIDER,
  LLM_ENABLED,
  OLLAMA_URL,
  OLLAMA_MODEL,
  OLLAMA_KEEP_ALIVE,
  GROQ_API_KEY,
  GROQ_MODEL,
  GROQ_FALLBACK_MODEL,
  BRAIN_MAX_HISTORY,
  BRAIN_GROUP_TRIGGER,
  BRAIN_DM_ALWAYS,
  BROOK_DEFAULT_MOOD,
  MOOD_AUTO_PHANTOM,
  // CORTEX / PHANTOM
  CORTEX_TAGS,
  PHANTOM_STRESS_THRESHOLD,
  checkMediaColumns,
  checkStorageColumns,
  checkScopeColumns,
  ensureMediaBucket,
  resolveAuthorDisplay,
  containsBadWord,
  sanitizeIlikePattern,
};
