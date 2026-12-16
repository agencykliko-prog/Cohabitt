-- Retrait de Duo Search : plus de création ni d'accès aux groupes, et les groupes existants
-- ne comptent plus dans la réservation (identités du groupe, répartition).
-- Les tables groups / group_members et leurs données restent en base, inutilisées.
create or replace function private.resa_missing(p_listing text, p_tenant text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare l public.listings; miss jsonb := '[]'::jsonb;
begin
  select * into l from public.listings where id = p_listing;
  if l.demo then return miss; end if;
  if not exists (select 1 from public.accounts where tel = p_tenant and id_status = 'verified') then miss := miss || '"tenant_id"'; end if;
  if not exists (select 1 from public.accounts where tel = l.owner_tel and id_status = 'verified') then miss := miss || '"owner_id"'; end if;
  if not exists (select 1 from public.verifications v where v.listing_id = l.id and v.kind in ('occupancy','ownership') and v.status = 'approved') then miss := miss || '"right"'; end if;
  if l.kind = 'location' and not l.housing_verified then miss := miss || '"housing"'; end if;
  return miss;
end $$;

create or replace function private.build_agreement(p_listing text, p_tenant text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare l public.listings; occ jsonb;
begin
  select * into l from public.listings where id = p_listing;
  select jsonb_build_array(prenom) into occ from public.accounts where tel = p_tenant;
  return jsonb_build_object('title', l.title, 'lieu', concat_ws(', ', nullif(l.quartier, ''), coalesce(l.commune, l.ville)), 'kind', l.kind,
    'loyer', l.data -> 'loyer', 'part', case when l.kind = 'coloc' then l.data -> 'part' end, 'charges', l.data -> 'charges',
    'caution', l.data -> 'caution', 'avance', l.data -> 'avance', 'rules', l.data -> 'rules', 'occupation', l.data -> 'occupation',
    'annonceur', coalesce(split_part(l.contact_name, ' ·', 1), 'L’annonceur'), 'occupants', coalesce(occ, '[]'::jsonb), 'split', null,
    'at', extract(epoch from now()) * 1000);
end $$;

-- resa_act : on retire uniquement le contrôle « chaque membre du groupe vérifié »
do $$
declare def text; old text;
begin
  def := pg_get_functiondef('public.resa_act(text, text, text, uuid, boolean)'::regprocedure);
  old := E'        select group_id into gid from public.group_members where tel = t;\n        if gid is not null and exists (select 1 from public.group_members m join public.accounts a on a.tel = m.tel where m.group_id = gid and a.id_status <> ''verified'') then raise exception ''group_id_required''; end if;\n';
  if position(old in def) > 0 then execute replace(def, old, ''); end if;
end $$;

-- Plus aucun accès aux fonctions de groupe depuis le site
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('group_accept','group_create','group_join','group_leave','group_mine','group_prefs','group_update','group_view') loop
    execute format('revoke execute on function %s from anon, authenticated, public', f);
  end loop;
end $$;
