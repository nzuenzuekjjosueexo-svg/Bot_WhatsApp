-- ============================================================
-- === MIGRATION BROOK v3.0 ===
-- À exécuter dans : Supabase Dashboard → SQL Editor → New query.
-- Idempotent : peut être relancée sans risque.
-- ============================================================

-- 1. Isolation des données class_infos -----------------------
ALTER TABLE class_infos
  ADD COLUMN IF NOT EXISTS created_by TEXT,
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS storage_url TEXT,    -- remplace le base64 en DB
  ADD COLUMN IF NOT EXISTS storage_path TEXT;   -- chemin dans Supabase Storage

-- Rétro-compatibilité : toutes les infos existantes étaient publiques
-- (saisies par les admins, consultables par toute la promo). On les marque
-- explicitement publiques pour que le scoping !info ne les masque pas.
UPDATE class_infos SET is_public = true WHERE is_public IS NULL;

-- Index pour les requêtes de scoping
CREATE INDEX IF NOT EXISTS idx_class_infos_scope
  ON class_infos(cle, is_public, created_by);

-- 2. Anti-doublons rappels -----------------------------------
CREATE TABLE IF NOT EXISTS rappels_envoyes (
  id SERIAL PRIMARY KEY,
  evenement_id TEXT NOT NULL,  -- id (uuid) de la ressource class_infos
  type_rappel TEXT NOT NULL,   -- 'J-3' ou 'J-1'
  envoye_le TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(evenement_id, type_rappel)
);

-- 3. Mémoire CORTEX ------------------------------------------
CREATE TABLE IF NOT EXISTS cours_cortex (
  id SERIAL PRIMARY KEY,
  titre TEXT NOT NULL,
  contenu_indexable TEXT NOT NULL,
  resume TEXT NOT NULL,
  mots_cles TEXT[],
  enregistre_par TEXT NOT NULL,
  enregistre_le TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Historique PHANTOM (métriques hebdo) --------------------
CREATE TABLE IF NOT EXISTS phantom_log (
  id SERIAL PRIMARY KEY,
  score_stress INTEGER NOT NULL,
  semaine TEXT NOT NULL,   -- format 'YYYY-WW'
  message_count INTEGER,
  night_messages INTEGER,
  stress_hits INTEGER,
  panic_hits INTEGER,
  questions_count INTEGER,
  calcule_le TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- Storage : créer le bucket 'brook-medias' (public) si besoin.
-- À faire via Dashboard → Storage → New bucket → name = brook-medias.
-- (Le code tente aussi de le créer automatiquement au démarrage.)
-- ============================================================
