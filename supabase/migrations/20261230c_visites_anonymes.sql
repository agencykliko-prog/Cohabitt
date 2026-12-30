-- Fréquentation anonyme (onglet « Visiteurs ») : ni compte, ni nom, ni numéro, ni adresse IP.
-- Écriture : visit_hit (assets/visites.js). Lecture : admin_visits (administrateurs). Effacement après 90 jours.
create table public.site_visits (
  id uuid primary key, visitor uuid not null,
  started_at timestamptz not null default now(), seen_at timestamptz not null default now(),
  source text not null default 'direct', device text not null default 'ordinateur', pages int not null default 0);
create table public.site_views (
  id bigint generated always as identity primary key,
  visit uuid not null references public.site_visits(id) on delete cascade,
  at timestamptz not null default now(), path text not null, listing text);
create index site_visits_started on public.site_visits (started_at);
create index site_visits_seen on public.site_visits (seen_at);
create index site_views_at on public.site_views (at);
create index site_views_visit on public.site_views (visit);
alter table public.site_visits enable row level security;
alter table public.site_views enable row level security;
revoke all on public.site_visits, public.site_views from public, anon, authenticated;

create or replace function public.visit_hit(p_visitor uuid, p_visit uuid, p_path text default null, p_listing text default null, p_source text default null, p_device text default null)
returns void language plpgsql security definer set search_path to '' as $$
declare pth text; src text; dev text; n int;
begin
  if p_visitor is null or p_visit is null then return; end if;
  if p_path is null then
    update public.site_visits set seen_at = now() where id = p_visit and visitor = p_visitor and seen_at > now() - interval '30 minutes';
    return;
  end if;
  pth := regexp_replace(regexp_replace(split_part(split_part(p_path, '?', 1), '#', 1), '(index)?\.html$', ''), '(.)/$', '\1');
  if pth !~ '^/[A-Za-z0-9/_-]{0,119}$' then return; end if;
  if (select count(*) from public.site_views where at >= date_trunc('day', now())) >= 50000 then return; end if;
  src := case when p_source ~ '^[a-z0-9.-]{2,60}$' then p_source else 'direct' end;
  dev := case when p_device in ('telephone', 'tablette', 'ordinateur') then p_device else 'ordinateur' end;
  insert into public.site_visits as v (id, visitor, source, device, pages) values (p_visit, p_visitor, src, dev, 1)
    on conflict (id) do update set seen_at = now(), pages = v.pages + 1 where v.visitor = p_visitor and v.pages < 200
    returning pages into n;
  if n is null then return; end if;
  insert into public.site_views (visit, path, listing)
    values (p_visit, pth, case when p_listing ~ '^[a-z0-9][a-z0-9-]{2,60}$' then p_listing end);
end $$;
revoke all on function public.visit_hit(uuid, uuid, text, text, text, text) from public;
grant execute on function public.visit_hit(uuid, uuid, text, text, text, text) to anon, authenticated;

create or replace function private.visit_period(p_from timestamptz, p_prev timestamptz)
returns jsonb language sql stable security definer set search_path to '' as $$
  with v as (select * from public.site_visits where started_at >= p_from),
       w as (select s.path, s.listing, s.visit from public.site_views s where s.at >= p_from)
  select jsonb_build_object(
    'visitors', (select count(distinct visitor) from v), 'visits', (select count(*) from v), 'views', (select count(*) from w),
    'prev', (select count(distinct visitor) from public.site_visits where started_at >= p_prev and started_at < p_from),
    'secs', (select coalesce(round(avg(extract(epoch from seen_at - started_at))), 0) from v),
    'sources', coalesce((select jsonb_agg(x) from (select source k, count(*) n from v group by 1 order by 2 desc, 1 limit 12) x), '[]'),
    'devices', coalesce((select jsonb_agg(x) from (select device k, count(*) n from v group by 1 order by 2 desc) x), '[]'),
    'pages', coalesce((select jsonb_agg(x) from (select path k, count(*) n from w where listing is null group by 1 order by 2 desc, 1 limit 10) x), '[]'),
    'listings', coalesce((select jsonb_agg(x) from (select listing k, count(distinct visit) n from w where listing is not null group by 1 order by 2 desc, 1 limit 10) x), '[]'));
$$;
revoke all on function private.visit_period(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.admin_visits(p_live boolean default false)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare d timestamptz := date_trunc('day', now()); live int;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  select count(distinct visitor) into live from public.site_visits where seen_at > now() - interval '2 minutes';
  if p_live then return jsonb_build_object('live', live); end if;
  return jsonb_build_object('live', live,
    'since', (select min(started_at) from public.site_visits),
    'd1', private.visit_period(d, d - interval '1 day'),
    'd7', private.visit_period(d - interval '6 days', d - interval '13 days'),
    'd30', private.visit_period(d - interval '29 days', d - interval '59 days'),
    'days', coalesce((select jsonb_agg(jsonb_build_object('d', x.d, 'n', x.n)) from (
        select to_char(started_at, 'YYYY-MM-DD') d, count(distinct visitor) n from public.site_visits where started_at >= d - interval '29 days' group by 1) x), '[]'),
    'byListing', coalesce((select jsonb_object_agg(x.listing, x.n) from (select listing, count(distinct visit) n from public.site_views where listing is not null group by 1) x), '{}'),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('at', r.started_at, 'seen', r.seen_at, 'source', r.source, 'device', r.device, 'pages', r.pages,
        'path', (select jsonb_agg(jsonb_build_object('p', s.path, 'l', s.listing) order by s.id) from (select * from public.site_views where visit = r.id order by id limit 20) s)) order by r.started_at desc)
      from (select * from public.site_visits order by started_at desc limit 100) r), '[]'));
end $$;
revoke all on function public.admin_visits(boolean) from public, anon;
grant execute on function public.admin_visits(boolean) to authenticated;

select cron.schedule('visites-purge', '30 3 * * *', $c$delete from public.site_visits where started_at < now() - interval '90 days'$c$);
