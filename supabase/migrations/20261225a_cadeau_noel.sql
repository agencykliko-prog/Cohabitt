-- Cadeau de Noël 2026 : les 2 premières annonces de chaque compte sont offertes, tous profils confondus.
-- Fin automatique le 31 décembre 2026 à minuit (Abidjan = UTC). Rien n'est ajouté au portefeuille :
-- le droit est calculé à la volée, donc il disparaît seul et les tarifs normaux reprennent.
create or replace function private.gift_conf()
returns table (free int, ends timestamptz, label text)
language sql immutable set search_path to '' as $$
  select 2, timestamptz '2027-01-01 00:00:00+00', 'Cadeau de Noël'::text
$$;

-- Annonces offertes restantes. Une annonce supprimée compte ; une annonce refusée avec crédit rendu ne compte pas.
create or replace function private.gift_left(p_tel text)
returns int language sql stable security definer set search_path to '' as $$
  select case when now() < g.ends then greatest(0, g.free - (
    select count(*) from public.listings l
    where l.owner_tel = p_tel and l.paid_with = g.label and not coalesce(l.credit_back, false))::int) else 0 end
  from private.gift_conf() g
$$;
revoke all on function private.gift_conf() from public;
revoke all on function private.gift_left(text) from public;

create or replace function private.wallet_json(p_tel text)
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce((select jsonb_build_object(
    'own', w.own, 'ownUntil', coalesce(extract(epoch from w.own_until) * 1000, 0),
    'sk', w.sk, 'contacts', w.contacts, 'weekUntil', coalesce(extract(epoch from w.week_until) * 1000, 0))
    from public.wallets w where w.tel = p_tel),
    '{"own":0,"ownUntil":0,"sk":0,"contacts":0,"weekUntil":0}'::jsonb)
    || jsonb_build_object('gift', private.gift_left(p_tel));
$$;

create or replace function public.public_settings()
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('prices', s.prices, 'whatsapp', s.whatsapp, 'email', s.email, 'hours', s.hours,
    'gift', (select case when now() < g.ends then jsonb_build_object('free', g.free, 'until', extract(epoch from g.ends) * 1000) end from private.gift_conf() g))
  from public.app_settings s where s.id = 1;
$$;

create or replace function public.publish_listing(p_session text, p_listing jsonb, p_token text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare p_tel text := private.session_tel(p_session); a public.accounts; grp text; lid text := p_listing ->> 'id'; until_at timestamptz := now() + interval '30 days'; k text := p_listing ->> 'kind';
        offered boolean := false; paid text;
begin
  select * into a from public.accounts where tel = p_tel;
  if not found then raise exception 'no_account'; end if;
  if a.suspended then raise exception 'suspended'; end if;
  if lid is null or lid !~ '^u-[a-z0-9-]{6,40}$' or exists (select 1 from public.listings where id = lid) then raise exception 'bad_id'; end if;
  if char_length(coalesce(p_token, '')) < 24 then raise exception 'bad_token'; end if;
  if pg_column_size(p_listing) > 40000 or jsonb_array_length(coalesce(p_listing -> 'photos', '[]'::jsonb)) > 10 then raise exception 'too_big'; end if;
  if k not in ('location','recherche','coloc') then raise exception 'bad_kind'; end if;
  if (k = 'coloc') <> (p_listing ->> 'role' = 'occupant') then raise exception 'bad_kind'; end if;
  grp := case when p_listing ->> 'role' = 'proprietaire' then 'own' else 'sk' end;

  -- Verrou sur le portefeuille : deux publications simultanées ne peuvent pas prendre la même annonce offerte
  insert into public.wallets (tel) values (p_tel) on conflict do nothing;
  perform 1 from public.wallets where tel = p_tel for update;
  -- Un pack illimité en cours passe d'abord ; sinon l'annonce offerte, puis les crédits achetés
  if not (grp = 'own' and exists (select 1 from public.wallets where tel = p_tel and own_until > now())) then
    offered := private.gift_left(p_tel) > 0;
  end if;
  if offered then
    paid := (select label from private.gift_conf());
  else
    if not private.take_credit(p_tel, grp) then raise exception 'no_credit'; end if;
    paid := (select label from public.payments where tel = p_tel and status = 'paid' order by created_at desc limit 1);
  end if;

  insert into public.listings (id, kind, role, title, ville, commune, quartier, data, owner_tel, owner_key, contact_name, token_hash, paid_with, until)
  values (lid, k, p_listing ->> 'role', left(p_listing ->> 'title', 120), left(p_listing ->> 'ville', 60),
    nullif(left(p_listing ->> 'commune', 60), ''), nullif(left(p_listing ->> 'quartier', 80), ''),
    (p_listing - 'tel' - 'contact' - 'id' - 'user'), p_tel, 'tel:' || p_tel, left(p_listing ->> 'contact', 80),
    encode(extensions.digest(p_token, 'sha256'), 'hex'), paid, until_at);
  perform private.refresh_trust(null, lid);
  return jsonb_build_object('id', lid, 'until', extract(epoch from until_at) * 1000, 'wallet', private.wallet_json(p_tel), 'offered', offered);
end $function$;

-- Annonce offerte refusée : c'est l'annonce offerte qui est rendue, pas un crédit payant
create or replace function public.admin_set_listing(p_id text, p_status text, p_reason text default null, p_restore boolean default false)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare l public.listings;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('published','refused','hidden') then raise exception 'bad_status'; end if;
  select * into l from public.listings where id = p_id;
  if not found then raise exception 'not_found'; end if;
  update public.listings set status = p_status, reason = case when p_status = 'published' then null else left(p_reason, 200) end,
    credit_back = (p_status = 'refused' and p_restore) or (l.credit_back and p_status <> 'published') where id = p_id;
  if p_status = 'refused' and p_restore and l.owner_tel is not null and not l.credit_back
     and l.paid_with is distinct from (select label from private.gift_conf()) then
    insert into public.wallets (tel) values (l.owner_tel) on conflict do nothing;
    if l.role = 'proprietaire' then update public.wallets set own = own + 1, updated_at = now() where tel = l.owner_tel;
    else update public.wallets set sk = sk + 1, updated_at = now() where tel = l.owner_tel; end if;
  end if;
  return jsonb_build_object('ok', true);
end $function$;
