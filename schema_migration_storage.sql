-- Migration : médias via Supabase Storage (bucket privé class-media)
-- Exécuter dans Supabase SQL Editor.
-- media_path stocke le CHEMIN du fichier dans le bucket (ex: math_tp.pdf),
-- pas une URL signée (les URLs signées expirent).
-- Les anciennes lignes en media_base64 restent lisibles (rétro-compatibilité).

alter table public.class_infos
  add column if not exists media_path text;

comment on column public.class_infos.media_path is
  'Chemin du fichier joint dans le bucket Storage class-media (ex: math_tp.pdf)';
