-- Migration : colonnes média pour !garder / !info avec pièces jointes
-- Exécuter dans Supabase SQL Editor si class_infos existe déjà sans ces colonnes.

alter table public.class_infos
  add column if not exists media_mime text,
  add column if not exists media_base64 text;

comment on column public.class_infos.media_mime is
  'Type MIME du fichier joint (ex: application/pdf, image/jpeg)';

comment on column public.class_infos.media_base64 is
  'Contenu binaire encodé en base64 pour PDF/images';
