-- Personnes qui cherchent des colocataires (annonces « recherche » et « coloc ») :
-- rappel tous les 2 jours tant qu'il manque une photo sur l'annonce ou la pièce d'identité du compte.
-- Le rappel s'affiche dans la cloche et, si l'appareil l'a accepté, en notification du téléphone (Web Push).
-- Il s'arrête dès que la photo est ajoutée ET que la pièce est envoyée (même en cours d'examen).
-- Corrige aussi la règle des 7 jours : une pièce refusée (« rejected ») compte comme une pièce manquante.

alter table public.accounts add column if not exists profile_reminded_at timestamptz;
alter table public.notifications add column if not exists push_at timestamptz;

-- ---------- Ce qui manque à un compte ----------
-- null : aucune annonce de colocation en ligne, ou rien ne manque
create or replace function private.profile_missing(p_tel text) returns jsonb language sql stable security definer set search_path = '' as $$
  with live as (
    select id, title, created_at, jsonb_array_length(case when jsonb_typeof(data -> 'photos') = 'array' then data -> 'photos' else '[]'::jsonb end) n
    from public.listings where owner_tel = p_tel and status = 'published' and not demo and kind in ('recherche', 'coloc') and until > now()),
  p as (select id, title from live where n = 0 order by created_at desc limit 1),
  d as (select a.id_status in ('none', 'rejected') as docs from public.accounts a where a.tel = p_tel)
  select jsonb_build_object('docs', d.docs, 'photo', (select id from p), 'title', (select title from p))
  from d where exists (select 1 from live) and (d.docs or exists (select 1 from p));
$$;

-- ---------- Rappel ----------
create or replace function private.profile_notice(p_tel text, p_key text) returns boolean language plpgsql security definer set search_path = '' as $$
declare m jsonb := private.profile_missing(p_tel); a public.accounts; docs boolean; photo boolean; piece text;
begin
  if m is null then return false; end if;
  select * into a from public.accounts where tel = p_tel;
  docs := (m ->> 'docs')::boolean; photo := m ->> 'photo' is not null;
  piece := case when a.id_status = 'rejected' then 'une nouvelle pièce d’identité (la précédente a été refusée)' else 'votre pièce d’identité' end;
  delete from public.notifications where tel = p_tel and kind = 'profile_todo' and read_at is null;   -- un seul rappel non lu à la fois
  perform private.notify(p_tel, 'profile_todo',
    case when docs and photo then 'Ajoutez votre photo et confirmez votre compte' when docs then 'Confirmez votre compte' else 'Ajoutez votre photo' end,
    case when docs and photo then 'Il manque votre photo et ' || piece || '.'
         when docs then 'Envoyez ' || piece || '.'
         else 'Votre annonce « ' || left(m ->> 'title', 80) || ' » n’a pas encore de photo. Ajoutez-la en un geste.' end
    || case when docs and a.verify_by > now() then ' Sans pièce envoyée avant le ' || to_char(a.verify_by, 'DD/MM') || ', vos annonces seront supprimées.' else '' end,
    'account:todo', 'todo:' || p_tel || ':' || p_key);
  update public.accounts set profile_reminded_at = now() where tel = p_tel;
  return true;
end $$;

create or replace function private.profile_remind() returns int language plpgsql security definer set search_path = '' as $$
declare t text; total int := 0;
begin
  for t in select a.tel from public.accounts a where not a.suspended
      and coalesce(a.profile_reminded_at, '-infinity') < now() - interval '47 hours'
      and private.profile_missing(a.tel) is not null loop
    if private.profile_notice(t, now()::date::text) then total := total + 1; end if;
  end loop;
  return total;
end $$;

-- ---------- Photo ajoutée à une annonce déjà en ligne ----------
-- Le fichier est déposé dans un dossier « <annonce>-<suffixe> » du stockage ; seul son titulaire peut le rattacher.
create or replace function public.listing_add_photo(p_session text, p_listing text, p_folder text, p_room text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t text := private.session_tel(p_session); l public.listings; base text := 'https://nwavbauqfmgliknjowwa.supabase.co/storage/v1/object/public/listing-photos/';
  r text := btrim(regexp_replace(coalesce(p_room, ''), '[<>"]', '', 'g')); ph jsonb;
begin
  select * into l from public.listings where id = p_listing for update;
  if not found or l.owner_tel is distinct from t then raise exception 'not_owner'; end if;
  if l.status <> 'published' or l.kind not in ('recherche', 'coloc') then raise exception 'not_online'; end if;
  if jsonb_typeof(l.data -> 'photos') = 'array' and jsonb_array_length(l.data -> 'photos') > 0 then raise exception 'has_photo'; end if;
  if coalesce(p_folder, '') !~ '^u-[a-z0-9-]{6,40}$' or p_folder not like p_listing || '-%' then raise exception 'bad_photo'; end if;
  if (select count(*) from storage.objects where bucket_id = 'listing-photos' and name in (p_folder || '/0.jpg', p_folder || '/t0.jpg')) < 2 then raise exception 'bad_photo'; end if;
  ph := jsonb_build_array(jsonb_build_object('room', case when char_length(r) between 2 and 40 then r else 'Photo 1' end,
    'src', base || p_folder || '/0.jpg', 'thumb', base || p_folder || '/t0.jpg'));
  update public.listings set data = jsonb_set(data, '{photos}', ph) where id = l.id;
  delete from public.notifications where tel = t and kind = 'profile_todo' and read_at is null;
  return jsonb_build_object('photos', ph, 'todo', private.profile_missing(t));
end $$;

-- Pièce envoyée ou validée : le rappel non lu disparaît (le suivant ne parlera que de ce qui manque encore)
create or replace function private.trg_profile_docs() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.id_status in ('pending', 'verified') and old.id_status is distinct from new.id_status then
    delete from public.notifications where tel = new.tel and read_at is null and (kind = 'profile_todo' or dedupe like 'idrem:%');
  end if;
  return null;
end $$;
drop trigger if exists account_profile_docs on public.accounts;
create trigger account_profile_docs after update of id_status on public.accounts for each row execute function private.trg_profile_docs();

create or replace function private.account_get_internal(p_tel text)
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select case when a.tel is null then null else jsonb_build_object('tel', a.tel, 'prenom', a.prenom, 'email', a.email, 'role', a.role,
    'suspended', a.suspended, 'since', extract(epoch from a.created_at) * 1000, 'wallet', private.wallet_json(a.tel),
    'verified', a.id_status = 'verified', 'idStatus', a.id_status, 'verifyBy', extract(epoch from a.verify_by) * 1000,
    'todo', private.profile_missing(a.tel)) end
  from (select 1) x left join public.accounts a on a.tel = p_tel;
$function$;

-- ---------- Règle des 7 jours : « refusée » = manquante ----------
create or replace function private.trg_account_identity() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.id_status = 'verified' then
    new.verify_by := null;
  elsif new.id_status in ('none', 'rejected') and old.id_status not in ('none', 'rejected')
    and (new.verify_by is not null or exists (select 1 from public.listings where owner_tel = new.tel and status = 'published' and not demo)) then
    new.verify_by := greatest(coalesce(new.verify_by, now() + interval '7 days'), now() + interval '2 days');
  end if;
  return new;
end $$;

create or replace function private.trg_listing_rules() returns trigger language plpgsql security definer set search_path = '' as $$
declare d text := btrim(coalesce(new.data ->> 'desc', '')); a public.accounts;
begin
  if new.demo then return new; end if;
  if char_length(d) < 20 or d = 'Pas encore de description.' then raise exception 'desc_required'; end if;
  -- La photo d'une personne qui cherche un logement est une photo de profil : pas de pièce à préciser
  if new.kind <> 'recherche' and exists (
    select 1 from jsonb_array_elements(coalesce(new.data -> 'photos', '[]'::jsonb)) p
    where btrim(coalesce(p ->> 'room', '')) !~ '^[^<>"]{2,44}$' or btrim(p ->> 'room') ~* '^photo\s*[0-9]*$') then
    raise exception 'photo_label_required';
  end if;
  select * into a from public.accounts where tel = new.owner_tel for update;
  if found and a.id_status in ('none', 'rejected') then
    if a.verify_by < now() then raise exception 'verify_first'; end if;   -- délai dépassé : identité d'abord
    if a.verify_by is null then update public.accounts set verify_by = now() + interval '7 days' where tel = a.tel; end if;
  end if;
  return new;
end $$;

create or replace function private.identity_expire() returns int language plpgsql security definer set search_path = public as $$
declare a accounts; n int; total int := 0;
begin
  for a in select * from accounts where id_status in ('none', 'rejected') and verify_by < now() for update skip locked loop
    update listings set status = 'deleted', reason = 'Identité non confirmée sous 7 jours'
      where owner_tel = a.tel and status = 'published' and not demo;
    get diagnostics n = row_count;
    if n > 0 then
      total := total + n;
      delete from notifications where tel = a.tel and kind = 'profile_todo' and read_at is null;
      perform private.notify(a.tel, 'verify_docs', case when n > 1 then 'Vos annonces ont été supprimées' else 'Votre annonce a été supprimée' end,
        'Votre identité n’a pas été confirmée dans les 7 jours. Envoyez votre pièce d’identité dans Mon compte → Vérifications pour pouvoir publier à nouveau.',
        'account:verif', 'idexp:' || a.tel || ':' || extract(epoch from a.verify_by)::bigint);
    end if;
  end loop;
  return total;
end $$;

-- Rappel d'identité des autres comptes (propriétaires, inscrits sans annonce) : pas de doublon avec profile_remind
create or replace function private.identity_remind() returns int language plpgsql security definer set search_path = public as $$
declare a accounts; live boolean; d int; total int := 0;
begin
  for a in select * from accounts x where id_status in ('none', 'rejected') and not suspended
      and coalesce(verify_reminded_at, created_at) < now() - interval '47 hours'
      and private.profile_missing(x.tel) is null for update skip locked loop
    live := a.verify_by > now() and exists (select 1 from listings where owner_tel = a.tel and status = 'published' and not demo);
    d := ceil(extract(epoch from a.verify_by - now()) / 86400);
    delete from notifications where tel = a.tel and read_at is null and dedupe like 'idrem:%';
    perform private.notify(a.tel, 'verify_docs', case when live then 'Confirmez votre identité' else 'Faites vérifier votre compte' end,
      case when live then 'Il vous reste ' || d || ' jour' || case when d > 1 then 's' else '' end || ' : envoyez votre pièce d’identité avant le ' || to_char(a.verify_by, 'DD/MM') || ', sinon vos annonces seront supprimées.'
        else 'Envoyez votre pièce d’identité dans Mon compte → Vérifications : c’est gratuit et votre profil affichera le badge « Compte certifié ».' end,
      'account:verif', 'idrem:' || a.tel || ':' || now()::date);
    update accounts set verify_reminded_at = now() where tel = a.tel;
    total := total + 1;
  end loop;
  return total;
end $$;

-- ---------- Après publication ----------
create or replace function private.trg_listing_new() returns trigger language plpgsql security definer set search_path = public as $$
declare a search_alerts; ids text; by_at timestamptz; need_id boolean; body text;
begin
  if new.demo or new.status <> 'published' then return new; end if;
  perform private.notify(new.owner_tel, 'listing_published', 'Annonce publiée',
    '« ' || new.title || ' » est en ligne pour 30 jours. Elle sera aussi diffusée sur la chaîne WhatsApp.', new.id, 'published:' || new.id);

  if new.kind = 'recherche' then
    perform private.profile_notice(new.owner_tel, new.id);   -- photo et pièce d'identité manquantes, en un seul message
  else
    select id_status, verify_by into ids, by_at from accounts where tel = new.owner_tel;
    need_id := coalesce(ids, 'none') not in ('verified', 'pending');
    body := case when need_id then 'Ajoutez votre pièce d’identité et ' else 'Ajoutez ' end ||
      case when new.kind = 'coloc' then 'un justificatif de votre droit d’accueillir un colocataire (bail, accord écrit du propriétaire)' else 'votre titre de propriété ou mandat de gestion' end ||
      ' dans Mon compte → Vérifications.';
    if need_id and by_at is not null then
      body := body || ' Sans pièce d’identité envoyée avant le ' || to_char(by_at, 'DD/MM') || ', vos annonces seront supprimées.';
    end if;
    perform private.notify(new.owner_tel, 'verify_docs', case when need_id then 'Confirmez votre identité' else 'Faites vérifier votre annonce' end, body, 'account:verif', 'verif:' || new.id);
    if new.kind = 'coloc' then update accounts set profile_reminded_at = now() where tel = new.owner_tel; end if;   -- prochain rappel dans 2 jours
  end if;

  for a in select * from search_alerts where tel is distinct from new.owner_tel loop
    if private.alert_match(a, new) then
      perform private.notify(a.tel, 'alert_match', 'Nouvelle annonce pour votre recherche',
        '« ' || new.title || ' » · ' || coalesce(nullif(new.commune, ''), new.ville) || ' · ' || private.fcfa(private.listing_per(new)) || ' / pers. / mois.', new.id, 'match:' || a.id || ':' || new.id);
    end if;
  end loop;
  return new;
end $$;

-- ---------- Notifications du téléphone (Web Push) ----------
create table if not exists public.push_subs (
  endpoint text primary key check (char_length(endpoint) <= 1000 and
    endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'),
  tel text not null references public.accounts (tel) on delete cascade,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now()
);
create index if not exists push_subs_tel on public.push_subs (tel);
-- Clés d'envoi (VAPID) : créées par la fonction push-notify à son premier appel, lisibles par elle seule
create table if not exists public.push_keys (id int primary key default 1 check (id = 1), public_key text not null, private_jwk jsonb not null);
alter table public.push_subs enable row level security;
alter table public.push_keys enable row level security;
revoke all on public.push_subs, public.push_keys from anon, authenticated;
grant all on public.push_subs, public.push_keys to service_role;

create or replace function public.push_save(p_session text, p_endpoint text, p_p256dh text, p_auth text) returns void language plpgsql security definer set search_path = '' as $$
declare t text := private.session_tel(p_session);
begin
  insert into public.push_subs (endpoint, tel, p256dh, auth) values (p_endpoint, t, p_p256dh, p_auth)
    on conflict (endpoint) do update set tel = excluded.tel, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  delete from public.push_subs where tel = t and endpoint not in (select endpoint from public.push_subs where tel = t order by created_at desc limit 5);
end $$;
create or replace function public.push_drop(p_session text, p_endpoint text) returns void language sql security definer set search_path = '' as $$
  delete from public.push_subs where endpoint = p_endpoint and tel = private.session_tel(p_session);
$$;

create or replace function private.trg_notif_push() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'profile_todo' and exists (select 1 from public.push_subs where tel = new.tel) then
    perform net.http_post(url := 'https://nwavbauqfmgliknjowwa.supabase.co/functions/v1/push-notify',
      body := jsonb_build_object('id', new.id), headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 15000);
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists notif_push on public.notifications;
create trigger notif_push after insert on public.notifications for each row execute function private.trg_notif_push();

-- WhatsApp (dès qu'il sera branché) : ces rappels en font partie, comme avant pour l'identité
create or replace function private.trg_notif_whatsapp() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('verify_docs', 'profile_todo') then
    perform net.http_post(
      url := 'https://nwavbauqfmgliknjowwa.supabase.co/functions/v1/wa-notify',
      body := jsonb_build_object('id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 10000);
  end if;
  return new;
exception when others then
  return new;
end $$;

revoke all on function private.profile_missing(text), private.profile_notice(text, text), private.profile_remind(), private.trg_profile_docs(), private.trg_notif_push() from public;
revoke all on function public.listing_add_photo(text, text, text, text), public.push_save(text, text, text, text), public.push_drop(text, text) from public;
grant execute on function public.listing_add_photo(text, text, text, text), public.push_save(text, text, text, text), public.push_drop(text, text) to anon, authenticated, service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'profil-rappel';
select cron.schedule('profil-rappel', '0 9 * * *', 'select private.profile_remind()');
