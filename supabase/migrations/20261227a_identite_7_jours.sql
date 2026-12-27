-- 1) Identité à confirmer dans les 7 jours qui suivent la première publication ; sinon les annonces du compte sont supprimées.
-- 2) Rappel tous les 2 jours aux comptes dont l'identité n'est pas vérifiée.
-- 3) Description obligatoire, et une description par photo (salon, cuisine, chambre…).
-- 4) Cadeau de Noël prolongé jusqu'au 10 janvier 2027 inclus (Abidjan = UTC).

-- ---------- Cadeau de Noël ----------
create or replace function private.gift_conf()
returns table (free int, ends timestamptz, label text)
language sql immutable set search_path to '' as $$
  select 1000000, timestamptz '2027-01-11 00:00:00+00', 'Cadeau de Noël'::text
$$;

-- ---------- Échéance d'identité, portée par le compte ----------
alter table public.accounts add column if not exists verify_by timestamptz;             -- date limite ; vide = aucune annonce en attente d'identité
alter table public.accounts add column if not exists verify_reminded_at timestamptz;    -- dernier rappel envoyé

-- Suivi de la pièce : validée → plus d'échéance ; refusée ou retirée → au moins 2 jours pour en renvoyer une
create or replace function private.trg_account_identity() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.id_status = 'verified' then
    new.verify_by := null;
  elsif new.id_status = 'none' and old.id_status <> 'none'
    and (new.verify_by is not null or exists (select 1 from public.listings where owner_tel = new.tel and status = 'published' and not demo)) then
    new.verify_by := greatest(coalesce(new.verify_by, now() + interval '7 days'), now() + interval '2 days');
  end if;
  return new;
end $$;
drop trigger if exists account_identity on public.accounts;
create trigger account_identity before update of id_status on public.accounts for each row execute function private.trg_account_identity();

-- ---------- Règles de publication ----------
-- Une erreur ici annule toute la publication : aucun crédit n'est décompté.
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
  if found and a.id_status = 'none' then
    if a.verify_by < now() then raise exception 'verify_first'; end if;   -- délai dépassé : identité d'abord
    if a.verify_by is null then update public.accounts set verify_by = now() + interval '7 days' where tel = a.tel; end if;
  end if;
  return new;
end $$;
drop trigger if exists listing_rules on public.listings;
create trigger listing_rules before insert on public.listings for each row execute function private.trg_listing_rules();

-- ---------- Compte : statut et échéance visibles par leur titulaire ----------
create or replace function private.account_get_internal(p_tel text)
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select case when a.tel is null then null else jsonb_build_object('tel', a.tel, 'prenom', a.prenom, 'email', a.email, 'role', a.role,
    'suspended', a.suspended, 'since', extract(epoch from a.created_at) * 1000, 'wallet', private.wallet_json(a.tel),
    'verified', a.id_status = 'verified', 'idStatus', a.id_status, 'verifyBy', extract(epoch from a.verify_by) * 1000) end
  from (select 1) x left join public.accounts a on a.tel = p_tel;
$function$;

-- ---------- Message après publication : la date limite y figure ----------
create or replace function private.trg_listing_new() returns trigger language plpgsql security definer set search_path = public as $$
declare a search_alerts; ids text; by_at timestamptz; need_id boolean; body text;
begin
  if new.demo or new.status <> 'published' then return new; end if;
  perform private.notify(new.owner_tel, 'listing_published', 'Annonce publiée',
    '« ' || new.title || ' » est en ligne pour 30 jours. Elle sera aussi diffusée sur la chaîne WhatsApp.', new.id, 'published:' || new.id);

  select id_status, verify_by into ids, by_at from accounts where tel = new.owner_tel;
  need_id := coalesce(ids, 'none') not in ('verified', 'pending');
  body := case
    when new.kind = 'recherche' then case when need_id then 'Ajoutez votre pièce d’identité dans Mon compte → Vérifications.' end
    when new.kind = 'coloc' then
      (case when need_id then 'Ajoutez votre pièce d’identité et ' else 'Ajoutez ' end) ||
      'un justificatif de votre droit d’accueillir un colocataire (bail, accord écrit du propriétaire) dans Mon compte → Vérifications.'
    else
      (case when need_id then 'Ajoutez votre pièce d’identité et ' else 'Ajoutez ' end) ||
      'votre titre de propriété ou mandat de gestion dans Mon compte → Vérifications.'
  end;
  if body is not null then
    if need_id and by_at is not null then
      body := body || ' Sans pièce d’identité envoyée avant le ' || to_char(by_at, 'DD/MM') || ', vos annonces seront supprimées.';
    end if;
    perform private.notify(new.owner_tel, 'verify_docs', case when need_id then 'Confirmez votre identité' else 'Faites vérifier votre annonce' end, body, 'account:verif', 'verif:' || new.id);
  end if;

  for a in select * from search_alerts where tel is distinct from new.owner_tel loop
    if private.alert_match(a, new) then
      perform private.notify(a.tel, 'alert_match', 'Nouvelle annonce pour votre recherche',
        '« ' || new.title || ' » · ' || coalesce(nullif(new.commune, ''), new.ville) || ' · ' || private.fcfa(private.listing_per(new)) || ' / pers. / mois.', new.id, 'match:' || a.id || ':' || new.id);
    end if;
  end loop;
  return new;
end $$;

-- Visiteurs prévenus sans attribuer la suppression automatique à l'annonceur
create or replace function private.trg_listing_status() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.demo or new.status = old.status then return new; end if;
  if new.status in ('hidden','refused') then
    perform private.notify(new.owner_tel, 'listing_removed', 'Annonce retirée',
      '« ' || new.title || ' » a été retirée par l’équipe Cohabitt' || coalesce(' : ' || nullif(new.reason, ''), '') || '. Contactez le service client si besoin.', 'account', 'removed:' || new.id || ':' || now()::date);
    perform private.unavailable(new, 'n’est plus disponible');
  elsif new.status = 'deleted' then
    perform private.unavailable(new, case when new.reason = 'Identité non confirmée sous 7 jours' then 'n’est plus disponible' else 'a été retirée par l’annonceur' end);
  end if;
  return new;
end $$;

-- ---------- Suppression à l'échéance (toutes les heures) ----------
-- Seuls les comptes sans pièce envoyée sont concernés : un dossier reçu et en cours d'examen n'est jamais pénalisé.
create or replace function private.identity_expire() returns int language plpgsql security definer set search_path = public as $$
declare a accounts; n int; total int := 0;
begin
  for a in select * from accounts where id_status = 'none' and verify_by < now() for update skip locked loop
    update listings set status = 'deleted', reason = 'Identité non confirmée sous 7 jours'
      where owner_tel = a.tel and status = 'published' and not demo;
    get diagnostics n = row_count;
    if n > 0 then
      total := total + n;
      perform private.notify(a.tel, 'verify_docs', case when n > 1 then 'Vos annonces ont été supprimées' else 'Votre annonce a été supprimée' end,
        'Votre identité n’a pas été confirmée dans les 7 jours. Envoyez votre pièce d’identité dans Mon compte → Vérifications pour pouvoir publier à nouveau.',
        'account:verif', 'idexp:' || a.tel || ':' || extract(epoch from a.verify_by)::bigint);
    end if;
  end loop;
  return total;
end $$;

-- ---------- Rappel tous les 2 jours (9 h, heure d'Abidjan) ----------
create or replace function private.identity_remind() returns int language plpgsql security definer set search_path = public as $$
declare a accounts; live boolean; d int; total int := 0;
begin
  for a in select * from accounts where id_status = 'none' and not suspended
      and coalesce(verify_reminded_at, created_at) < now() - interval '47 hours' for update skip locked loop
    live := a.verify_by > now() and exists (select 1 from listings where owner_tel = a.tel and status = 'published' and not demo);
    d := ceil(extract(epoch from a.verify_by - now()) / 86400);
    -- Un seul rappel non lu à la fois dans la cloche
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

revoke all on function private.identity_expire(), private.identity_remind(), private.trg_listing_rules(), private.trg_account_identity() from public;

-- Annonces déjà en ligne sans identité : 7 jours à partir d'aujourd'hui, pas de suppression immédiate
update public.accounts a set verify_by = now() + interval '7 days'
  where a.id_status = 'none' and a.verify_by is null
    and exists (select 1 from public.listings l where l.owner_tel = a.tel and l.status = 'published' and not l.demo);

select cron.unschedule(jobid) from cron.job where jobname in ('identite-echeance', 'identite-rappel');
select cron.schedule('identite-echeance', '5 * * * *', 'select private.identity_expire()');
select cron.schedule('identite-rappel', '0 9 * * *', 'select private.identity_remind()');
