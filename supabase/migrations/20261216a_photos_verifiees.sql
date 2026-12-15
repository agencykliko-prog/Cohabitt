-- Photos vérifiées : date de prise de vue, position GPS et empreinte visuelle de chaque photo.
-- Les coordonnées GPS exactes restent privées (table sans accès public) : le site n'affiche que
-- la date, la distance au quartier annoncé et le résultat du contrôle (listings.photo_check).
--
-- Une photo est « vérifiée » quand :
--   - elle vient de l'appareil photo (prise depuis Cohabitt) ou porte ses données d'origine (EXIF) ;
--   - elle a été prise il y a 60 jours au plus ;
--   - sa position GPS est connue et à 5 km au plus du quartier annoncé ;
--   - son empreinte ne correspond à aucune photo de l'annonce d'un autre annonceur.
-- Deux photos (ou plus) déjà publiées par un autre annonceur : l'annonce est masquée pour contrôle.

create table if not exists public.photo_proofs (
  listing_id text not null references public.listings(id) on delete cascade,
  idx int not null check (idx between 0 and 9),
  hash text not null check (hash ~ '^[0-9a-f]{16}$'),
  source text check (source in ('camera','exif')),
  taken_at timestamptz,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  accuracy real,
  km real,
  ok boolean not null default false,
  dup_of text,
  created_at timestamptz not null default now(),
  primary key (listing_id, idx)
);
create index if not exists photo_proofs_hash_idx on public.photo_proofs (hash);
alter table public.photo_proofs enable row level security;   -- aucun accès direct

alter table public.listings add column if not exists photo_check jsonb;

-- Distance de Hamming entre deux empreintes (64 bits en hexadécimal)
create or replace function private.hash_dist(a text, b text) returns int language sql immutable as $$
  select bit_count(('x' || a)::bit(64) # ('x' || b)::bit(64))::int
$$;

-- Avant publication : ces photos appartiennent-elles déjà à l'annonce d'un autre annonceur ?
create or replace function public.photo_dupes(p_session text, p_hashes text[])
returns int[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(i - 1 order by i), '{}')
  from unnest(p_hashes) with ordinality h(hash, i)
  where h.hash ~ '^[0-9a-f]{16}$' and exists (
    select 1 from photo_proofs p join listings l on l.id = p.listing_id
    where l.owner_tel is distinct from private.session_tel(p_session) and l.status <> 'deleted'
      and private.hash_dist(p.hash, h.hash) <= 4)
$$;

-- Après publication : enregistre les preuves et calcule le résultat public
create or replace function public.photo_proofs_submit(p_session text, p_listing text, p_proofs jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t text := private.session_tel(p_session); l listings; x jsonb; n int := 0; okc int := 0; dupc int := 0; d text; ok boolean; items jsonb := '[]';
begin
  select * into l from listings where id = p_listing;
  if not found or l.owner_tel is distinct from t then raise exception 'not_owner'; end if;
  if exists (select 1 from photo_proofs where listing_id = p_listing) then raise exception 'already_sent'; end if;
  if jsonb_typeof(p_proofs) <> 'array' or jsonb_array_length(p_proofs) > 10 then raise exception 'bad_proofs'; end if;
  for x in select * from jsonb_array_elements(p_proofs) loop
    if coalesce(x->>'hash', '') !~ '^[0-9a-f]{16}$' then continue; end if;
    d := null;
    select p.listing_id into d from photo_proofs p join listings o on o.id = p.listing_id
      where o.owner_tel is distinct from t and o.status <> 'deleted' and private.hash_dist(p.hash, x->>'hash') <= 4 limit 1;
    ok := d is null
      and coalesce(x->>'source', '') in ('camera','exif')
      and x->>'taken_at' is not null
      and (x->>'taken_at')::timestamptz between now() - interval '60 days' and now() + interval '1 day'
      and x->>'lat' is not null and x->>'lng' is not null
      and (x->>'km' is null or (x->>'km')::real <= 5);
    insert into photo_proofs (listing_id, idx, hash, source, taken_at, lat, lng, accuracy, km, ok, dup_of)
    values (p_listing, (x->>'idx')::int, x->>'hash', nullif(x->>'source', ''), (x->>'taken_at')::timestamptz,
            (x->>'lat')::float8, (x->>'lng')::float8, (x->>'accuracy')::real, (x->>'km')::real, ok, d);
    n := n + 1; okc := okc + ok::int; dupc := dupc + (d is not null)::int;
    items := items || jsonb_build_object('i', (x->>'idx')::int, 'ok', ok,
      'at', case when ok then (x->>'taken_at')::timestamptz end, 'km', case when ok then round((x->>'km')::numeric, 1) end);
  end loop;
  update listings set photo_check = jsonb_build_object('total', jsonb_array_length(coalesce(data->'photos', '[]')), 'verified', okc, 'dup', dupc, 'items', items)
  where id = p_listing;
  if dupc >= 2 or (dupc >= 1 and n = 1) then
    update listings set status = 'hidden', reason = 'Photos déjà publiées dans l’annonce d’un autre annonceur (contrôle automatique)' where id = p_listing;
  end if;
  return jsonb_build_object('total', n, 'verified', okc, 'dup', dupc, 'hidden', dupc >= 2 or (dupc >= 1 and n = 1),
    'check', (select photo_check from listings where id = p_listing));
end $$;

-- Centre de contrôle : preuves détaillées d'une annonce (avec GPS exact)
create or replace function public.admin_photo_proofs(p_listing text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('idx', idx, 'source', source, 'taken_at', taken_at, 'lat', lat, 'lng', lng,
    'accuracy', accuracy, 'km', km, 'ok', ok, 'dup_of', dup_of) order by idx) from photo_proofs where listing_id = p_listing), '[]'::jsonb);
end $$;

revoke all on function public.photo_dupes(text, text[]), public.photo_proofs_submit(text, text, jsonb), public.admin_photo_proofs(text) from public;
grant execute on function public.photo_dupes(text, text[]), public.photo_proofs_submit(text, text, jsonb) to anon, authenticated;
grant execute on function public.admin_photo_proofs(text) to authenticated;

-- Lecture publique du résultat du contrôle (les colonnes de listings sont accordées une par une)
grant select (photo_check) on public.listings to anon, authenticated;
