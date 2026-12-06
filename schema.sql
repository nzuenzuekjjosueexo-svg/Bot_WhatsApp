-- ============================================================
-- Schéma Supabase pour le bot WhatsApp de classe
-- Exécuter dans : Supabase Dashboard → SQL Editor → New query
-- ============================================================

create table if not exists public.class_infos (
  id uuid primary key default gen_random_uuid(),
  cle text not null unique,
  contenu text not null,
  created_by text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  media_mime text,
  media_base64 text,
  media_path text
);

comment on table public.class_infos is
  'Informations de classe stockées par le bot WhatsApp (!garder / !info)';

comment on column public.class_infos.cle is
  'Mot-clé normalisé (ex: examen, tp, devoir)';

comment on column public.class_infos.contenu is
  'Texte associé à la clé (date, salle, consignes, légende média…)';

comment on column public.class_infos.media_mime is
  'Type MIME du fichier joint (ex: application/pdf, image/jpeg)';

comment on column public.class_infos.media_base64 is
  'Contenu binaire encodé en base64 pour PDF/images (ancien format — remplacé par media_path)';

comment on column public.class_infos.media_path is
  'Chemin du fichier joint dans le bucket Storage class-media (ex: math_tp.pdf)';

-- Index pour les recherches par clé
create index if not exists idx_class_infos_cle on public.class_infos (cle);

-- Mise à jour automatique de updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_class_infos_updated_at on public.class_infos;

create trigger trg_class_infos_updated_at
  before update on public.class_infos
  for each row
  execute function public.set_updated_at();

-- RLS : le bot utilise la service_role key (accès complet côté serveur).
alter table public.class_infos enable row level security;

-- ============================================================
-- Migration (bases existantes créées avant ajout des médias)
-- Exécuter une seule fois si la table existe déjà sans ces colonnes :
-- ============================================================
-- alter table public.class_infos
--   add column if not exists media_mime text,
--   add column if not exists media_base64 text;
--
-- Migration Storage (médias dans le bucket class-media) :
-- voir schema_migration_storage.sql (colonne media_path).
