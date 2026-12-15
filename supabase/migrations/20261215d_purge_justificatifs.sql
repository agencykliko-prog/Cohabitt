-- Purge automatique des justificatifs de vérification
-- 1) Les fichiers d'une vérification décidée (validée ou refusée) depuis plus de 30 jours sont effacés
--    du stockage privé « verif-docs » ; la ligne garde la décision et reçoit purged_at.
-- 2) Les fichiers dont la vérification n'existe plus (compte supprimé) sont effacés aussi.
-- Le travail est fait par la fonction verif-docs (action « purge »), appelée chaque nuit à 03 h 00 UTC.
alter table public.verifications add column if not exists purged_at timestamptz;
create index if not exists verifications_purge_idx on public.verifications (reviewed_at) where purged_at is null and status in ('approved','rejected');

create or replace function public.verif_orphans()
returns setof text language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
   where o.bucket_id = 'verif-docs'
     and not exists (select 1 from public.verifications v where v.docs ? o.name)
   limit 500;
$$;
revoke all on function public.verif_orphans() from public, anon, authenticated;
grant execute on function public.verif_orphans() to service_role;

create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'purge-verif-docs';
select cron.schedule('purge-verif-docs', '0 3 * * *', $$
  select net.http_post(
    url := 'https://nwavbauqfmgliknjowwa.supabase.co/functions/v1/verif-docs',
    headers := '{"Content-Type": "application/json", "apikey": "sb_publishable_1e2GYZmpcWHUfJ6iBwFpUg_jjosKYhF"}'::jsonb,
    body := '{"action": "purge"}'::jsonb,
    timeout_milliseconds := 60000);
$$);
