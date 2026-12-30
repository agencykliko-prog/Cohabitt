-- Suppression définitive d'un utilisateur depuis le centre de contrôle.
-- Appelée uniquement par la fonction Edge « user-delete » (service_role), qui vérifie l'administrateur
-- puis efface les fichiers dont cette fonction renvoie la liste.
-- Les paiements sont gardés pour la comptabilité (10 ans), sans lien avec la personne.
alter table public.payments alter column tel drop not null;

create or replace function public.account_delete(p_tel text, p_admin text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare a public.accounts; ids text[]; folders text[]; photos jsonb; docs jsonb; n_pay int;
begin
  if not exists (select 1 from public.admins where email = lower(p_admin)) then raise exception 'forbidden'; end if;
  select * into a from public.accounts where tel = p_tel for update;
  if not found then raise exception 'not_found'; end if;
  -- Un paiement lancé il y a moins d'une heure peut encore aboutir : on attend, pour ne pas encaisser sans client
  if exists (select 1 from public.payments where tel = p_tel and status = 'pending' and not demo and created_at > now() - interval '1 hour') then
    raise exception 'payment_pending';
  end if;

  select coalesce(array_agg(id), '{}') into ids from public.listings where owner_tel = p_tel;
  -- Dossiers de photos de ses annonces, sauf ceux qu'une annonce d'un autre utilisateur utilise
  select coalesce(array_agg(distinct f), '{}') into folders from (
    select unnest(ids) f
    union select m[1] from public.listings l, regexp_matches(coalesce(l.data ->> 'photos', ''), '/listing-photos/(u-[a-z0-9-]+)/', 'g') m where l.owner_tel = p_tel
  ) x where not exists (select 1 from public.listings o where o.owner_tel is distinct from p_tel
                          and (o.id = x.f or coalesce(o.data ->> 'photos', '') like '%/listing-photos/' || x.f || '/%'));
  select coalesce(jsonb_agg(name), '[]') into photos from storage.objects where bucket_id = 'listing-photos' and split_part(name, '/', 1) = any(folders);
  select coalesce(jsonb_agg(name), '[]') into docs from storage.objects where bucket_id = 'verif-docs' and split_part(name, '/', 1) = p_tel;

  -- Prévient les visiteurs dont la visite est annulée, puis efface les annonces (signalements, réservations, visites, avis en cascade)
  update public.listings set status = 'deleted' where owner_tel = p_tel and status = 'published';
  delete from public.unlocks where owner_key in (select owner_key from public.listings where owner_tel = p_tel);
  delete from public.listings where owner_tel = p_tel;
  delete from public.visits where visitor_tel = p_tel or owner_tel = p_tel;
  delete from public.reviews where author_tel = p_tel or owner_tel = p_tel;
  delete from public.search_alerts where tel = p_tel;
  delete from public.sessions where tel = p_tel;
  delete from public.otp_codes where tel = p_tel;

  update public.payments set tel = null, status = case when status = 'pending' then 'expired' else status end where tel = p_tel;
  get diagnostics n_pay = row_count;
  delete from public.notifications where tel = p_tel;
  delete from public.accounts where tel = p_tel;   -- crédits, contacts débloqués, réservations, vérifications, rappels en cascade

  insert into public.admin_log (email, text) values (lower(p_admin), left(
    'Compte supprimé : ' || a.prenom || ' (numéro finissant par ' || right(p_tel, 4) || '), ' || cardinality(ids) || ' annonce(s)'
    || coalesce(' · motif : ' || nullif(trim(p_reason), ''), ''), 300));
  return jsonb_build_object('ok', true, 'listings', cardinality(ids), 'payments', n_pay, 'photos', photos, 'docs', docs);
end $$;
revoke all on function public.account_delete(text, text, text) from public, anon, authenticated;
grant execute on function public.account_delete(text, text, text) to service_role;
