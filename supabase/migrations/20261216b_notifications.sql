-- Notifications sur le site (cloche), alertes de recherche et demandes de visite.
-- Les 10 notifications : 1 nouvelle annonce correspondant à une alerte · 2 annonce publiée ·
-- 3 annonce bientôt expirée · 4 annonce expirée · 5 nouvelle demande de visite · 6 visite confirmée ·
-- 7 paiement confirmé · 8 paiement échoué · 9 annonce retirée ou indisponible · 10 rappel de recherche.
-- Tout passe par des fonctions : aucune table n'est lisible directement (RLS sans politique).

-- ---------- Tables ----------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  tel text not null,
  kind text not null,
  title text not null check (char_length(title) <= 140),
  body text check (char_length(body) <= 400),
  link text,
  dedupe text unique,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_tel_idx on public.notifications (tel, created_at desc);
alter table public.notifications enable row level security;

create table if not exists public.search_alerts (
  id uuid primary key default gen_random_uuid(),
  tel text not null,
  place text not null default '' check (place = '' or place ~ '^[cv]:.{1,80}$'),
  budget int not null default 0 check (budget >= 0),
  kindf text not null default 'all' check (kindf in ('all','logement','recherche')),
  label text check (char_length(label) <= 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_reminded_at timestamptz,
  unique (tel, place, budget, kindf)
);
alter table public.search_alerts enable row level security;

create table if not exists public.visits (
  id uuid primary key default gen_random_uuid(),
  listing_id text not null references public.listings(id) on delete cascade,
  owner_tel text not null,
  visitor_tel text not null,
  slot timestamptz not null,
  proposed_slot timestamptz,
  state text not null default 'requested' check (state in ('requested','proposed','confirmed','declined','cancelled')),
  message text check (char_length(message) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists visits_listing_idx on public.visits (listing_id, state);
alter table public.visits enable row level security;

-- ---------- Outils ----------
create or replace function private.notify(p_tel text, p_kind text, p_title text, p_body text, p_link text, p_dedupe text default null)
returns void language sql security definer set search_path = public as $$
  insert into notifications (tel, kind, title, body, link, dedupe)
  select p_tel, p_kind, left(p_title, 140), left(p_body, 400), p_link, p_dedupe
  where p_tel is not null and p_tel <> ''
  on conflict (dedupe) do nothing;
$$;

-- Prix comparable au budget d'une recherche (par personne et par mois, comme sur le site)
create or replace function private.listing_per(l public.listings) returns numeric language sql immutable as $$
  select case l.kind
    when 'recherche' then coalesce((l.data->>'budget')::numeric, 0)
    when 'location' then coalesce((l.data->>'loyer')::numeric, 0) / greatest(1, case when coalesce((l.data->>'coloc')::boolean, false) then coalesce((l.data->>'occupants')::int, 1) else 1 end)
    else coalesce((l.data->>'part')::numeric, coalesce((l.data->>'loyer')::numeric, 0) / greatest(1, coalesce((l.data->>'chambres')::int, 1))) end
$$;

create or replace function private.alert_match(a public.search_alerts, l public.listings) returns boolean language sql immutable as $$
  select a.active
    and (a.kindf = 'all' or (a.kindf = 'recherche') = (l.kind = 'recherche'))
    and (a.place = '' or (left(a.place, 1) = 'c' and l.commune = substr(a.place, 3)) or (left(a.place, 1) = 'v' and l.ville = substr(a.place, 3)))
    and (a.budget = 0 or private.listing_per(l) <= a.budget)
$$;

create or replace function private.fcfa(n numeric) returns text language sql immutable as $$
  select replace(to_char(round(coalesce(n, 0)), 'FM999G999G999'), ',', ' ') || ' F'
$$;

-- ---------- Cloche : lire et marquer comme lu ----------
create or replace function public.notif_list(p_session text)
returns jsonb language sql stable security definer set search_path = public as $$
  with me as (select private.session_tel(p_session) tel)
  select jsonb_build_object(
    'unread', (select count(*) from notifications n, me where n.tel = me.tel and n.read_at is null),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'title', title, 'body', body, 'link', link, 'at', created_at, 'read', read_at is not null) order by created_at desc)
      from (select n.* from notifications n, me where n.tel = me.tel order by n.created_at desc limit 50) x), '[]'::jsonb));
$$;

create or replace function public.notif_read(p_session text, p_id uuid default null)
returns void language sql security definer set search_path = public as $$
  update notifications set read_at = now()
  where tel = private.session_tel(p_session) and read_at is null and (p_id is null or id = p_id);
$$;

-- ---------- Alertes de recherche ----------
create or replace function public.alert_list(p_session text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'place', place, 'budget', budget, 'kindf', kindf, 'label', label, 'at', created_at) order by created_at desc), '[]'::jsonb)
  from search_alerts where tel = private.session_tel(p_session) and active;
$$;

create or replace function public.alert_save(p_session text, p_place text, p_budget int, p_kindf text, p_label text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t text := private.session_tel(p_session);
begin
  if (select count(*) from search_alerts where tel = t and active) >= 5 then raise exception 'too_many'; end if;
  insert into search_alerts (tel, place, budget, kindf, label)
  values (t, coalesce(p_place, ''), greatest(coalesce(p_budget, 0), 0), coalesce(p_kindf, 'all'), left(p_label, 120))
  on conflict (tel, place, budget, kindf) do update set active = true, label = excluded.label;
  return public.alert_list(p_session);
end $$;

create or replace function public.alert_delete(p_session text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  delete from search_alerts where id = p_id and tel = private.session_tel(p_session);
  return public.alert_list(p_session);
end $$;

-- ---------- Demandes de visite ----------
create or replace function private.visit_json(v public.visits, viewer text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', v.id, 'state', v.state, 'slot', v.slot, 'proposed', v.proposed_slot, 'message', v.message, 'at', v.created_at,
    'mine', v.visitor_tel = viewer,
    'visitor', (select prenom from accounts where tel = v.visitor_tel),
    'verified', (select id_status = 'verified' from accounts where tel = v.visitor_tel))
$$;

create or replace function public.visit_mine(p_session text, p_listing text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text := private.session_tel(p_session); l listings;
begin
  select * into l from listings where id = p_listing;
  if not found or l.demo then return jsonb_build_object('can', false); end if;
  if l.owner_tel = t then
    return jsonb_build_object('can', true, 'role', 'owner', 'items', coalesce((select jsonb_agg(private.visit_json(v, t) order by v.slot)
      from visits v where v.listing_id = p_listing and v.state in ('requested','proposed','confirmed') and coalesce(v.proposed_slot, v.slot) > now() - interval '2 hours'), '[]'::jsonb));
  end if;
  return jsonb_build_object('can', exists (select 1 from unlocks u where u.tel = t and u.owner_key = l.owner_key) and l.status = 'published', 'role', 'visitor',
    'mine', (select private.visit_json(v, t) from visits v where v.listing_id = p_listing and v.visitor_tel = t order by v.created_at desc limit 1));
end $$;

create or replace function public.visit_request(p_session text, p_listing text, p_slot timestamptz, p_message text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t text := private.session_tel(p_session); l listings; who text; vid uuid;
begin
  select * into l from listings where id = p_listing and status = 'published' and not demo;
  if not found then raise exception 'not_found'; end if;
  if l.owner_tel = t then raise exception 'own_listing'; end if;
  if not exists (select 1 from unlocks u where u.tel = t and u.owner_key = l.owner_key) then raise exception 'not_unlocked'; end if;
  if p_slot < now() + interval '1 hour' or p_slot > now() + interval '30 days' then raise exception 'bad_slot'; end if;
  if exists (select 1 from visits where listing_id = p_listing and visitor_tel = t and state in ('requested','proposed','confirmed') and coalesce(proposed_slot, slot) > now()) then raise exception 'already'; end if;
  if (select count(*) from visits where visitor_tel = t and created_at > now() - interval '1 day') >= 10 then raise exception 'too_many'; end if;
  insert into visits (listing_id, owner_tel, visitor_tel, slot, message) values (p_listing, l.owner_tel, t, p_slot, nullif(left(btrim(coalesce(p_message, '')), 300), '')) returning id into vid;
  select prenom into who from accounts where tel = t;
  perform private.notify(l.owner_tel, 'visit_request', 'Nouvelle demande de visite',
    coalesce(who, 'Une personne') || ' souhaite visiter « ' || l.title || ' » le ' || to_char(p_slot, 'DD/MM à HH24"h"MI') || '. Confirmez ou proposez un autre créneau.', l.id);
  return public.visit_mine(p_session, p_listing);
end $$;

create or replace function public.visit_respond(p_session text, p_visit uuid, p_action text, p_slot timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t text := private.session_tel(p_session); v visits; l listings; s timestamptz;
begin
  select * into v from visits where id = p_visit for update;
  if not found then raise exception 'not_found'; end if;
  select * into l from listings where id = v.listing_id;
  if t = v.owner_tel then
    if p_action = 'confirm' and v.state = 'requested' then
      update visits set state = 'confirmed', updated_at = now() where id = v.id;
      perform private.notify(v.visitor_tel, 'visit_confirmed', 'Visite confirmée',
        '« ' || l.title || ' » : rendez-vous le ' || to_char(v.slot, 'DD/MM à HH24"h"MI') || '. Ne versez aucune somme avant la visite.', l.id);
    elsif p_action = 'propose' and v.state in ('requested','proposed') then
      if p_slot is null or p_slot < now() + interval '1 hour' or p_slot > now() + interval '30 days' then raise exception 'bad_slot'; end if;
      update visits set state = 'proposed', proposed_slot = p_slot, updated_at = now() where id = v.id;
      perform private.notify(v.visitor_tel, 'visit_proposed', 'Nouveau créneau de visite proposé',
        'Pour « ' || l.title || ' », l’annonceur propose le ' || to_char(p_slot, 'DD/MM à HH24"h"MI') || '. Acceptez-le depuis l’annonce.', l.id);
    elsif p_action = 'decline' and v.state in ('requested','proposed','confirmed') then
      update visits set state = 'declined', updated_at = now() where id = v.id;
      perform private.notify(v.visitor_tel, 'visit_declined', 'Visite non disponible',
        'L’annonceur ne peut pas vous recevoir pour « ' || l.title || ' » à ce créneau. Vous pouvez en demander un autre.', l.id);
    else raise exception 'bad_state'; end if;
  elsif t = v.visitor_tel then
    if p_action = 'accept' and v.state = 'proposed' then
      update visits set state = 'confirmed', slot = proposed_slot, updated_at = now() where id = v.id returning slot into s;
      perform private.notify(v.owner_tel, 'visit_confirmed', 'Visite confirmée',
        '« ' || l.title || ' » : ' || coalesce((select prenom from accounts where tel = v.visitor_tel), 'le visiteur') || ' viendra le ' || to_char(s, 'DD/MM à HH24"h"MI') || '.', l.id);
    elsif p_action = 'cancel' and v.state in ('requested','proposed','confirmed') then
      update visits set state = 'cancelled', updated_at = now() where id = v.id;
      perform private.notify(v.owner_tel, 'visit_cancelled', 'Visite annulée',
        coalesce((select prenom from accounts where tel = v.visitor_tel), 'Le visiteur') || ' a annulé sa visite de « ' || l.title || ' ».', l.id);
    else raise exception 'bad_state'; end if;
  else raise exception 'not_allowed'; end if;
  return public.visit_mine(p_session, v.listing_id);
end $$;

-- ---------- Déclencheurs ----------
-- 1 et 2 : nouvelle annonce publiée
create or replace function private.trg_listing_new() returns trigger language plpgsql security definer set search_path = public as $$
declare a search_alerts;
begin
  if new.demo or new.status <> 'published' then return new; end if;
  perform private.notify(new.owner_tel, 'listing_published', 'Annonce publiée',
    '« ' || new.title || ' » est en ligne pour 30 jours. Elle sera aussi diffusée sur la chaîne WhatsApp.', new.id, 'published:' || new.id);
  for a in select * from search_alerts where tel is distinct from new.owner_tel loop
    if private.alert_match(a, new) then
      perform private.notify(a.tel, 'alert_match', 'Nouvelle annonce pour votre recherche',
        '« ' || new.title || ' » · ' || coalesce(nullif(new.commune, ''), new.ville) || ' · ' || private.fcfa(private.listing_per(new)) || ' / pers. / mois.', new.id, 'match:' || a.id || ':' || new.id);
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists listing_new_notify on public.listings;
create trigger listing_new_notify after insert on public.listings for each row execute function private.trg_listing_new();

-- 9 : annonce retirée par la modération, supprimée ou louée → l'annonceur et les visiteurs en cours
create or replace function private.unavailable(p_listing public.listings, p_why text) returns void language plpgsql security definer set search_path = public as $$
declare v visits;
begin
  for v in select * from visits where listing_id = p_listing.id and state in ('requested','proposed','confirmed') loop
    update visits set state = 'cancelled', updated_at = now() where id = v.id;
    perform private.notify(v.visitor_tel, 'listing_unavailable', 'Annonce indisponible',
      '« ' || p_listing.title || ' » ' || p_why || ' : votre demande de visite est annulée.', p_listing.id, 'unav:' || p_listing.id || ':' || v.visitor_tel);
  end loop;
end $$;

create or replace function private.trg_listing_status() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.demo or new.status = old.status then return new; end if;
  if new.status in ('hidden','refused') then
    perform private.notify(new.owner_tel, 'listing_removed', 'Annonce retirée',
      '« ' || new.title || ' » a été retirée par l’équipe Cohabitt' || coalesce(' : ' || nullif(new.reason, ''), '') || '. Contactez le service client si besoin.', 'account', 'removed:' || new.id || ':' || now()::date);
    perform private.unavailable(new, 'n’est plus disponible');
  elsif new.status = 'deleted' then
    perform private.unavailable(new, 'a été retirée par l’annonceur');
  end if;
  return new;
end $$;
drop trigger if exists listing_status_notify on public.listings;
create trigger listing_status_notify after update of status on public.listings for each row execute function private.trg_listing_status();

create or replace function private.trg_resa_rented() returns trigger language plpgsql security definer set search_path = public as $$
declare l listings;
begin
  if new.state = 'rented' and old.state <> 'rented' and not new.demo then
    select * into l from listings where id = new.listing_id;
    if found then perform private.unavailable(l, 'vient d’être louée'); end if;
  end if;
  return new;
end $$;
drop trigger if exists resa_rented_notify on public.reservations;
create trigger resa_rented_notify after update of state on public.reservations for each row execute function private.trg_resa_rented();

-- 7 et 8 : paiement confirmé ou échoué
create or replace function private.trg_payment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'paid' and (tg_op = 'INSERT' or old.status is distinct from 'paid') then
    perform private.notify(new.tel, 'payment_ok', 'Paiement confirmé',
      coalesce(new.label, 'Votre achat') || ' · ' || private.fcfa(new.amount) || case when new.demo then ' (paiement simulé). Vos crédits sont disponibles.' else ' payés avec Wave. Vos crédits sont disponibles.' end, 'account', 'pay_ok:' || new.id);
  elsif new.status in ('failed','expired') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    perform private.notify(new.tel, 'payment_failed', 'Paiement non abouti',
      coalesce(new.label, 'Votre achat') || ' · ' || private.fcfa(new.amount) || ' : le paiement Wave n’a pas été validé. Aucun montant n’a été débité ; vous pouvez réessayer.', 'account', 'pay_ko:' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists payment_notify on public.payments;
create trigger payment_notify after insert or update of status on public.payments for each row execute function private.trg_payment();

-- 3, 4 et 10 : tâche quotidienne (9 h, heure d'Abidjan = UTC)
create or replace function private.notif_daily() returns void language plpgsql security definer set search_path = public as $$
declare l listings; a search_alerts; n int;
begin
  for l in select * from listings where not demo and status = 'published' and until between now() and now() + interval '3 days' loop
    perform private.notify(l.owner_tel, 'listing_expiring', 'Annonce bientôt expirée',
      '« ' || l.title || ' » expire le ' || to_char(l.until, 'DD/MM') || '. Renouvelez-la depuis Mon compte pour rester visible.', 'account', 'expsoon:' || l.id || ':' || l.until::date);
  end loop;
  for l in select * from listings where not demo and status = 'published' and until < now() and until > now() - interval '3 days' loop
    perform private.notify(l.owner_tel, 'listing_expired', 'Annonce expirée',
      '« ' || l.title || ' » n’est plus visible depuis le ' || to_char(l.until, 'DD/MM') || '. Renouvelez-la en un clic depuis Mon compte.', 'account', 'expired:' || l.id || ':' || l.until::date);
  end loop;
  for a in select * from search_alerts where active and created_at < now() - interval '6 days' and coalesce(last_reminded_at, created_at) < now() - interval '7 days' loop
    select count(*) into n from listings x where not x.demo and x.status = 'published' and x.created_at > now() - interval '7 days' and x.owner_tel is distinct from a.tel and private.alert_match(a, x);
    perform private.notify(a.tel, 'search_reminder', 'Votre recherche de logement',
      case when n > 0 then n || ' nouvelle' || case when n > 1 then 's annonces correspondent' else ' annonce correspond' end || ' à « ' || coalesce(a.label, 'votre recherche') || ' » cette semaine.'
           else 'Rien de nouveau cette semaine pour « ' || coalesce(a.label, 'votre recherche') || ' ». Élargissez la zone ou le budget pour voir plus d’annonces.' end,
      'search:' || a.id, 'remind:' || a.id || ':' || to_char(now(), 'IYYY-IW'));
    update search_alerts set last_reminded_at = now() where id = a.id;
  end loop;
  delete from notifications where created_at < now() - interval '90 days';
end $$;

select cron.schedule('notif-daily', '0 9 * * *', 'select private.notif_daily()');

-- ---------- Droits ----------
revoke all on function public.notif_list(text), public.notif_read(text, uuid), public.alert_list(text), public.alert_save(text, text, int, text, text),
  public.alert_delete(text, uuid), public.visit_mine(text, text), public.visit_request(text, text, timestamptz, text), public.visit_respond(text, uuid, text, timestamptz) from public;
grant execute on function public.notif_list(text), public.notif_read(text, uuid), public.alert_list(text), public.alert_save(text, text, int, text, text),
  public.alert_delete(text, uuid), public.visit_mine(text, text), public.visit_request(text, text, timestamptz, text), public.visit_respond(text, uuid, text, timestamptz) to anon, authenticated;
