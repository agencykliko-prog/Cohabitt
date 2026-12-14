-- Cohabitt — annonces, comptes, crédits, paiements, contacts débloqués (appliqué le 14/12/2026)
-- Principe : aucune table n'est modifiable directement depuis le site. Le public ne lit que les
-- annonces en ligne (sans numéro). Toute écriture passe par une fonction qui applique les règles.

-- ============ Tables ============
create table public.accounts (
  tel        text primary key check (tel ~ '^0[0-9]{9}$'),
  prenom     text not null check (char_length(prenom) between 2 and 40),
  role       text not null default 'locataire',
  id_status  text not null default 'none' check (id_status in ('none','pending','verified')),
  suspended  boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.wallets (
  tel        text primary key references public.accounts(tel) on delete cascade,
  own        int not null default 0 check (own >= 0),
  own_until  timestamptz,
  sk         int not null default 0 check (sk >= 0),
  contacts   int not null default 0 check (contacts >= 0),
  week_until timestamptz,
  updated_at timestamptz not null default now()
);

create table public.listings (
  id           text primary key check (id ~ '^[a-z0-9][a-z0-9-]{2,60}$'),
  kind         text not null check (kind in ('coloc','location','recherche')),
  role         text,
  title        text not null check (char_length(title) between 3 and 120),
  ville        text not null,
  commune      text,
  quartier     text,
  data         jsonb not null default '{}'::jsonb,
  status       text not null default 'published' check (status in ('published','refused','hidden','deleted')),
  reason       text,
  credit_back  boolean not null default false,
  paid_with    text,
  demo         boolean not null default false,
  owner_tel    text references public.accounts(tel) on delete set null,
  owner_key    text not null,
  contact_name text,
  token_hash   text,
  created_at   timestamptz not null default now(),
  until        timestamptz
);
create index listings_public_idx on public.listings (status, created_at desc);
create index listings_owner_idx on public.listings (owner_key);

create table public.payments (
  id         text primary key,
  tel        text not null references public.accounts(tel),
  product    text not null,
  label      text not null,
  amount     int not null check (amount > 0),
  status     text not null default 'paid' check (status in ('paid','refunded','failed')),
  listing_id text references public.listings(id) on delete set null,
  demo       boolean not null default true,
  created_at timestamptz not null default now()
);
create index payments_date_idx on public.payments (created_at desc);

create table public.unlocks (
  tel        text not null references public.accounts(tel) on delete cascade,
  owner_key  text not null,
  listing_id text references public.listings(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (tel, owner_key)
);

alter table public.accounts enable row level security;
alter table public.wallets  enable row level security;
alter table public.listings enable row level security;
alter table public.payments enable row level security;
alter table public.unlocks  enable row level security;

revoke all on public.accounts, public.wallets, public.listings, public.payments, public.unlocks from anon, authenticated;
grant select (id, kind, role, title, ville, commune, quartier, data, status, demo, created_at, until) on public.listings to anon, authenticated;
create policy "Annonces en ligne visibles par tous" on public.listings for select to anon, authenticated
  using (status = 'published' and (until is null or until > now()));

-- ============ Grille tarifaire (référence serveur) ============
create or replace function private.offer(p_key text)
returns table (grp text, label text, amount int, credits int, days int)
language sql immutable set search_path = '' as $$
  select o.grp, o.label, o.amount, o.credits, o.days from (values
    ('own3','own','Pack découverte · 3 annonces',1000,3,0),
    ('own10','own','Pack standard · 10 annonces',2000,10,0),
    ('ownPro','own','Pack professionnel · illimité 14 j',5000,0,14),
    ('sk2','sk','Pack découverte · 2 annonces',1000,2,0),
    ('sk5','sk','Pack standard · 5 annonces',2000,5,0),
    ('c3','contact','Pack découverte · 3 contacts',1000,3,0),
    ('week','contact','Pass semaine · contacts 7 j',2500,0,7)
  ) o(k, grp, label, amount, credits, days) where o.k = p_key;
$$;

create or replace function private.wallet_json(p_tel text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object(
    'own', w.own, 'ownUntil', coalesce(extract(epoch from w.own_until) * 1000, 0),
    'sk', w.sk, 'contacts', w.contacts, 'weekUntil', coalesce(extract(epoch from w.week_until) * 1000, 0))
    from public.wallets w where w.tel = p_tel),
    '{"own":0,"ownUntil":0,"sk":0,"contacts":0,"weekUntil":0}'::jsonb);
$$;

create or replace function private.check_tel(p_tel text)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_tel is null or p_tel !~ '^0[0-9]{9}$' then raise exception 'bad_tel'; end if;
end $$;

-- ============ Fonctions appelées par le site ============
create or replace function public.account_upsert(p_tel text, p_prenom text default null, p_role text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.accounts;
begin
  perform private.check_tel(p_tel);
  if p_prenom is not null and char_length(trim(p_prenom)) >= 2 then
    insert into public.accounts (tel, prenom, role) values (p_tel, left(trim(p_prenom), 40), coalesce(p_role, 'locataire'))
      on conflict (tel) do update set prenom = excluded.prenom, role = coalesce(p_role, public.accounts.role);
  end if;
  select * into a from public.accounts where tel = p_tel;
  if not found then return null; end if;
  return jsonb_build_object('tel', a.tel, 'prenom', a.prenom, 'role', a.role, 'suspended', a.suspended,
    'since', extract(epoch from a.created_at) * 1000, 'wallet', private.wallet_json(a.tel));
end $$;

create or replace function public.wallet_get(p_tel text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_tel(p_tel);
  return private.wallet_json(p_tel);
end $$;

-- PAIEMENT SIMULÉ (demo = true) tant que Wave n'est pas branché :
-- avec Wave, le crédit sera fait par le webhook de confirmation, plus par le navigateur.
create or replace function public.buy_offer(p_tel text, p_offer text, p_listing text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o record; pid text;
begin
  perform private.check_tel(p_tel);
  if not exists (select 1 from public.accounts where tel = p_tel) then raise exception 'no_account'; end if;
  if exists (select 1 from public.accounts where tel = p_tel and suspended) then raise exception 'suspended'; end if;
  select * into o from private.offer(p_offer);
  if not found then raise exception 'bad_offer'; end if;
  pid := 'WV' || (100000000 + floor(random() * 900000000))::bigint;
  insert into public.payments (id, tel, product, label, amount, listing_id, demo)
    values (pid, p_tel, p_offer, o.label, o.amount, (select id from public.listings where id = p_listing), true);
  insert into public.wallets (tel) values (p_tel) on conflict do nothing;
  if o.grp = 'own' then
    update public.wallets set own = own + o.credits,
      own_until = case when o.days > 0 then greatest(coalesce(own_until, now()), now()) + make_interval(days => o.days) else own_until end,
      updated_at = now() where tel = p_tel;
  elsif o.grp = 'sk' then
    update public.wallets set sk = sk + o.credits, updated_at = now() where tel = p_tel;
  else
    update public.wallets set contacts = contacts + o.credits,
      week_until = case when o.days > 0 then greatest(coalesce(week_until, now()), now()) + make_interval(days => o.days) else week_until end,
      updated_at = now() where tel = p_tel;
  end if;
  return jsonb_build_object('payment', pid, 'label', o.label, 'amount', o.amount, 'wallet', private.wallet_json(p_tel));
end $$;

create or replace function private.take_credit(p_tel text, p_grp text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into public.wallets (tel) values (p_tel) on conflict do nothing;
  if p_grp = 'own' then
    if exists (select 1 from public.wallets where tel = p_tel and own_until > now()) then return true; end if;
    update public.wallets set own = own - 1, updated_at = now() where tel = p_tel and own > 0;
  else
    update public.wallets set sk = sk - 1, updated_at = now() where tel = p_tel and sk > 0;
  end if;
  return found;
end $$;

create or replace function public.publish_listing(p_tel text, p_listing jsonb, p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.accounts; grp text; lid text := p_listing ->> 'id'; until_at timestamptz := now() + interval '30 days';
begin
  perform private.check_tel(p_tel);
  select * into a from public.accounts where tel = p_tel;
  if not found then raise exception 'no_account'; end if;
  if a.suspended then raise exception 'suspended'; end if;
  if lid is null or lid !~ '^u-[a-z0-9-]{6,40}$' or exists (select 1 from public.listings where id = lid) then raise exception 'bad_id'; end if;
  if char_length(coalesce(p_token, '')) < 24 then raise exception 'bad_token'; end if;
  if pg_column_size(p_listing) > 40000 or jsonb_array_length(coalesce(p_listing -> 'photos', '[]'::jsonb)) > 10 then raise exception 'too_big'; end if;
  if (p_listing ->> 'kind') not in ('location','recherche') then raise exception 'bad_kind'; end if;
  grp := case when p_listing ->> 'role' = 'proprietaire' then 'own' else 'sk' end;
  if not private.take_credit(p_tel, grp) then raise exception 'no_credit'; end if;
  insert into public.listings (id, kind, role, title, ville, commune, quartier, data, owner_tel, owner_key, contact_name, token_hash, paid_with, until)
  values (lid, p_listing ->> 'kind', p_listing ->> 'role', left(p_listing ->> 'title', 120), left(p_listing ->> 'ville', 60),
    nullif(left(p_listing ->> 'commune', 60), ''), nullif(left(p_listing ->> 'quartier', 80), ''),
    (p_listing - 'tel' - 'contact' - 'id' - 'user'), p_tel, 'tel:' || p_tel, left(p_listing ->> 'contact', 80),
    encode(extensions.digest(p_token, 'sha256'), 'hex'),
    (select label from public.payments where tel = p_tel order by created_at desc limit 1), until_at);
  return jsonb_build_object('id', lid, 'until', extract(epoch from until_at) * 1000, 'wallet', private.wallet_json(p_tel));
end $$;

create or replace function private.owned(p_id text, p_token text)
returns public.listings language plpgsql security definer set search_path = '' as $$
declare l public.listings;
begin
  select * into l from public.listings where id = p_id and token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and status <> 'deleted';
  if not found then raise exception 'not_owner'; end if;
  return l;
end $$;

create or replace function public.renew_listing(p_id text, p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.listings; until_at timestamptz;
begin
  l := private.owned(p_id, p_token);
  if not private.take_credit(l.owner_tel, case when l.role = 'proprietaire' then 'own' else 'sk' end) then raise exception 'no_credit'; end if;
  until_at := greatest(coalesce(l.until, now()), now()) + interval '30 days';
  update public.listings set until = until_at where id = p_id;
  return jsonb_build_object('until', extract(epoch from until_at) * 1000, 'wallet', private.wallet_json(l.owner_tel));
end $$;

create or replace function public.delete_listing(p_id text, p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.listings;
begin
  l := private.owned(p_id, p_token);
  update public.listings set status = 'deleted' where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.unlock_contact(p_tel text, p_listing text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.listings; w public.wallets; charged boolean := false;
begin
  perform private.check_tel(p_tel);
  if not exists (select 1 from public.accounts where tel = p_tel and not suspended) then raise exception 'no_account'; end if;
  select * into l from public.listings where id = p_listing and status = 'published';
  if not found then raise exception 'not_found'; end if;
  if l.owner_tel is distinct from p_tel and not exists (select 1 from public.unlocks where tel = p_tel and owner_key = l.owner_key) then
    insert into public.wallets (tel) values (p_tel) on conflict do nothing;
    select * into w from public.wallets where tel = p_tel for update;
    if coalesce(w.week_until > now(), false) then null;
    elsif w.contacts > 0 then update public.wallets set contacts = contacts - 1, updated_at = now() where tel = p_tel; charged := true;
    else raise exception 'no_credit'; end if;
    insert into public.unlocks (tel, owner_key, listing_id) values (p_tel, l.owner_key, l.id);
  end if;
  return jsonb_build_object('id', l.id, 'tel', l.owner_tel, 'contact', l.contact_name, 'charged', charged, 'wallet', private.wallet_json(p_tel));
end $$;

create or replace function public.my_unlocks(p_tel text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_tel(p_tel);
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'tel', l.owner_tel, 'contact', l.contact_name))
    from public.listings l
    where l.status = 'published' and (l.owner_tel = p_tel or l.owner_key in (select owner_key from public.unlocks where tel = p_tel))), '[]'::jsonb);
end $$;

-- ============ Centre de contrôle (admins uniquement) ============
create or replace function public.admin_dump()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'listings', coalesce((select jsonb_agg(to_jsonb(l) - 'token_hash' || jsonb_build_object('unlocks', (select count(*) from public.unlocks u where u.owner_key = l.owner_key))) from public.listings l where l.status <> 'deleted'), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc) from public.payments p), '[]'::jsonb),
    'accounts', coalesce((select jsonb_agg(to_jsonb(a)) from public.accounts a), '[]'::jsonb));
end $$;

create or replace function public.admin_set_listing(p_id text, p_status text, p_reason text default null, p_restore boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.listings;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('published','refused','hidden') then raise exception 'bad_status'; end if;
  select * into l from public.listings where id = p_id;
  if not found then raise exception 'not_found'; end if;
  update public.listings set status = p_status, reason = case when p_status = 'published' then null else left(p_reason, 200) end,
    credit_back = (p_status = 'refused' and p_restore) or (l.credit_back and p_status <> 'published') where id = p_id;
  -- Retirée par la modération : le crédit revient (sauf fraude : case décochée)
  if p_status = 'refused' and p_restore and l.owner_tel is not null and not l.credit_back then
    insert into public.wallets (tel) values (l.owner_tel) on conflict do nothing;
    if l.role = 'proprietaire' then update public.wallets set own = own + 1, updated_at = now() where tel = l.owner_tel;
    else update public.wallets set sk = sk + 1, updated_at = now() where tel = l.owner_tel; end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_refund(p_payment text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  update public.payments set status = 'refunded' where id = p_payment and status = 'paid';
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_update_account(p_tel text, p_id_status text default null, p_suspended boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  update public.accounts set id_status = coalesce(p_id_status, id_status), suspended = coalesce(p_suspended, suspended) where tel = p_tel;
  if not found then raise exception 'not_found'; end if;
  if p_suspended then
    update public.listings set status = 'hidden', reason = 'Compte suspendu' where owner_tel = p_tel and status = 'published';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ============ Droits d'exécution ============
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function public.account_upsert(text, text, text), public.wallet_get(text), public.buy_offer(text, text, text),
  public.publish_listing(text, jsonb, text), public.renew_listing(text, text), public.delete_listing(text, text),
  public.unlock_contact(text, text), public.my_unlocks(text) to anon, authenticated;
grant execute on function public.admin_dump(), public.admin_set_listing(text, text, text, boolean),
  public.admin_refund(text), public.admin_update_account(text, text, boolean) to authenticated;
grant execute on function private.is_admin() to authenticated;

-- ============ Photos des annonces ============
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-photos', 'listing-photos', true, 2097152, array['image/jpeg','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg','image/webp'];

create policy "Dépôt des photos d'annonce" on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'listing-photos'
    and name ~ '^u-[a-z0-9-]{6,40}/(t?[0-9])\.(jpg|webp)$'
    and not exists (select 1 from public.listings l where l.id = split_part(name, '/', 1))
  );

-- Les 12 annonces d'exemple du site ont été copiées dans public.listings (demo = true).
