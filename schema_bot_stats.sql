-- ============================================================
-- Statistiques bot WhatsApp (singleton bot_stats)
-- Exécuter dans : Supabase Dashboard → SQL Editor → New query
-- ============================================================

create table if not exists public.bot_stats (
  id int primary key default 1 check (id = 1),  -- ligne singleton
  total_commands bigint not null default 0,
  total_messages_sent bigint not null default 0,
  media_saved bigint not null default 0,
  active_groups int not null default 0,
  updated_at timestamptz not null default now()
);

-- Insère la ligne singleton si absente
insert into public.bot_stats (id) values (1) on conflict (id) do nothing;

-- Fonction RPC pour incrément atomique (évite race conditions)
create or replace function public.increment_bot_stat(stat_column text)
returns void
language plpgsql
security definer
as $$
begin
  case stat_column
    when 'total_commands' then
      update public.bot_stats set total_commands = total_commands + 1, updated_at = now() where id = 1;
    when 'total_messages_sent' then
      update public.bot_stats set total_messages_sent = total_messages_sent + 1, updated_at = now() where id = 1;
    when 'media_saved' then
      update public.bot_stats set media_saved = media_saved + 1, updated_at = now() where id = 1;
    else
      raise exception 'Colonne invalide: %', stat_column;
  end case;
end;
$$;

-- Fonction pour mettre à jour active_groups
create or replace function public.set_active_groups(count int)
returns void
language plpgsql
security definer
as $$
begin
  update public.bot_stats set active_groups = count, updated_at = now() where id = 1;
end;
$$;

-- RLS : lecture publique pour le dashboard (clé anon)
alter table public.bot_stats enable row level security;

create policy "Lecture publique bot_stats"
  on public.bot_stats
  for select
  using (true);

-- Pas de policy insert/update pour anon — seul service_role (bot) écrit via RPC security definer

-- Lecture count class_infos pour le dashboard (RLS activé sans policy anon)
create policy "Lecture count class_infos"
  on public.class_infos
  for select
  using (true);

-- ============================================================
-- Realtime (obligatoire pour le dashboard « En direct »)
--
-- Sans cette étape, le dashboard fonctionne quand même via polling 5 s,
-- mais l'indicateur restera orange « Synchronisation… ».
--
-- Option A — Supabase Dashboard → Database → Publications
--   Cocher bot_stats et class_infos dans supabase_realtime
--
-- Option B — SQL Editor (ignorer l'erreur si la table y est déjà) :
-- ============================================================

-- alter publication supabase_realtime add table public.bot_stats;
-- alter publication supabase_realtime add table public.class_infos;

-- Décommentez les deux lignes ci-dessus, ou exécutez le bloc idempotent ci-dessous :
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bot_stats'
  ) then
    alter publication supabase_realtime add table public.bot_stats;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'class_infos'
  ) then
    alter publication supabase_realtime add table public.class_infos;
  end if;
end $$;
