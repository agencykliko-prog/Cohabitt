-- Avis des locataires et délai de réponse des annonceurs.
-- Un avis ne peut être laissé que par le locataire d'une location réellement conclue sur Cohabitt
-- (réservation à l'état « rented »), une seule fois par location. L'équipe peut masquer un avis.

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null unique references public.reservations(id) on delete cascade,
  listing_id text not null,
  owner_tel text not null,
  author_tel text not null,
  rating int not null check (rating between 1 and 5),
  text text check (char_length(text) <= 500),
  status text not null default 'published' check (status in ('published','hidden')),
  hidden_by text,
  created_at timestamptz not null default now()
);
create index if not exists reviews_owner_idx on public.reviews (owner_tel, status);
alter table public.reviews enable row level security;   -- aucun accès direct : tout passe par les fonctions ci-dessous

-- Délai de réponse : moment où l'annonceur accepte une demande de réservation
alter table public.reservations add column if not exists owner_replied_at timestamptz;
create or replace function private.resa_reply_time() returns trigger language plpgsql as $$
begin
  if new.intent_owner and not coalesce(old.intent_owner, false) and new.owner_replied_at is null then
    new.owner_replied_at := now();
  end if;
  return new;
end $$;
drop trigger if exists resa_reply_time on public.reservations;
create trigger resa_reply_time before update on public.reservations
  for each row execute function private.resa_reply_time();

-- Locations conclues en attente d'avis, pour la personne connectée
create or replace function public.reviews_pending(p_session text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'resa', s.id, 'title', l.title, 'lieu', concat_ws(', ', nullif(l.quartier, ''), nullif(l.commune, ''), l.ville),
      'annonceur', coalesce(a.prenom, l.contact_name), 'at', s.closed_at) order by s.closed_at desc), '[]'::jsonb)
  from reservations s
  join listings l on l.id = s.listing_id
  left join accounts a on a.tel = l.owner_tel
  where s.tenant_tel = private.session_tel(p_session) and s.state = 'rented' and s.demo = false
    and not exists (select 1 from reviews r where r.reservation_id = s.id);
$$;

-- Laisser un avis (1 à 5 étoiles, commentaire facultatif)
create or replace function public.review_submit(p_session text, p_resa uuid, p_rating int, p_text text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t text := private.session_tel(p_session); s reservations; l listings;
begin
  if t is null then raise exception 'not_signed_in'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'bad_rating'; end if;
  select * into s from reservations where id = p_resa;
  if not found or s.tenant_tel <> t or s.state <> 'rented' or s.demo then raise exception 'not_allowed'; end if;
  if exists (select 1 from reviews where reservation_id = p_resa) then raise exception 'already_reviewed'; end if;
  select * into l from listings where id = s.listing_id;
  insert into reviews (reservation_id, listing_id, owner_tel, author_tel, rating, text)
  values (p_resa, s.listing_id, l.owner_tel, t, p_rating, nullif(left(btrim(coalesce(p_text, '')), 500), ''));
  return jsonb_build_object('ok', true);
end $$;

-- Avis publics de l'annonceur d'une annonce (prénom de l'auteur réduit à l'initiale)
create or replace function public.reviews_for(p_listing text)
returns jsonb language sql stable security definer set search_path = public as $$
  with o as (select owner_tel from listings where id = p_listing and demo = false)
  select jsonb_build_object(
    'count', (select count(*) from reviews r, o where r.owner_tel = o.owner_tel and r.status = 'published'),
    'avg', (select round(avg(rating)::numeric, 1) from reviews r, o where r.owner_tel = o.owner_tel and r.status = 'published'),
    'items', coalesce((select jsonb_agg(x order by x->>'at' desc) from (
        select jsonb_build_object('rating', r.rating, 'text', r.text, 'at', r.created_at,
                                  'author', left(coalesce(a.prenom, 'Locataire'), 1) || '.') x
        from reviews r join o on r.owner_tel = o.owner_tel left join accounts a on a.tel = r.author_tel
        where r.status = 'published' order by r.created_at desc limit 5) q), '[]'::jsonb));
$$;

-- Centre de contrôle : liste et masquage des avis
create or replace function public.admin_reviews()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'listing', r.listing_id, 'title', l.title, 'owner', r.owner_tel,
      'owner_name', oa.prenom, 'author', r.author_tel, 'author_name', aa.prenom, 'rating', r.rating, 'text', r.text,
      'status', r.status, 'hidden_by', r.hidden_by, 'at', r.created_at) order by r.created_at desc)
    from reviews r left join listings l on l.id = r.listing_id
    left join accounts oa on oa.tel = r.owner_tel left join accounts aa on aa.tel = r.author_tel), '[]'::jsonb);
end $$;

create or replace function public.admin_set_review(p_id uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  update reviews set status = case when p_hidden then 'hidden' else 'published' end,
    hidden_by = case when p_hidden then coalesce(auth.jwt()->>'email', 'admin') end where id = p_id;
end $$;

revoke all on function public.reviews_pending(text), public.review_submit(text, uuid, int, text), public.reviews_for(text),
  public.admin_reviews(), public.admin_set_review(uuid, boolean) from public;
grant execute on function public.reviews_pending(text), public.review_submit(text, uuid, int, text), public.reviews_for(text) to anon, authenticated;
grant execute on function public.admin_reviews(), public.admin_set_review(uuid, boolean) to authenticated;
