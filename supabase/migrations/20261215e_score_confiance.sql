-- Score de confiance public (0-100) et historique de l'annonceur, par annonce publiée.
-- Aucune donnée personnelle : ni numéro, ni prénom. Appelée une fois au chargement du site.
--
-- Barème (transparent, affiché dans le guide) :
--   identité vérifiée                     +30
--   titre / mandat / droit d'accueillir   +25
--   logement vérifié par l'équipe         +15
--   locations conclues sur Cohabitt       +5 chacune, 15 max
--   ancienneté                            +1 par mois, 10 max
--   aucune annonce retirée par modération +5
--   annonce retirée par la modération     -20 chacune
--   annulations (dès 3 réservations)      jusqu'à -10 selon le taux
create or replace function public.trust_scores()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with o as (
    select l.owner_tel tel,
           min(a.created_at) since,
           count(distinct l2.id) published,
           count(distinct l2.id) filter (where l2.status in ('refused','hidden')) removed
    from listings l
    join accounts a on a.tel = l.owner_tel
    join listings l2 on l2.owner_tel = l.owner_tel and l2.demo = false
    where l.demo = false
    group by l.owner_tel
  ), r as (
    select l.owner_tel tel,
           count(*) filter (where s.state = 'rented') rented,
           count(*) filter (where s.state in ('reserved','rented','cancelled') and s.until is not null) engaged,
           count(*) filter (where s.state = 'cancelled' and s.until is not null) cancelled
    from reservations s join listings l on l.id = s.listing_id
    where l.demo = false and s.demo = false
    group by l.owner_tel
  ), d as (
    select distinct on (v.listing_id) v.listing_id, v.declared->>'status' declared
    from verifications v where v.kind in ('ownership','occupancy') and v.status = 'approved'
    order by v.listing_id, v.reviewed_at desc
  )
  select coalesce(jsonb_object_agg(l.id, jsonb_build_object(
      'score', greatest(0, least(100,
          case when (l.trust->>'identity')::boolean then 30 else 0 end
        + case when l.trust->>'right' = 'verified' then 25 else 0 end
        + case when (l.trust->>'housing')::boolean then 15 else 0 end
        + least(coalesce(r.rented, 0) * 5, 15)
        + least(floor(extract(epoch from now() - o.since) / 2592000)::int, 10)
        + case when coalesce(o.removed, 0) = 0 then 5 else 0 end
        - coalesce(o.removed, 0) * 20
        - case when coalesce(r.engaged, 0) >= 3 then round(10.0 * r.cancelled / r.engaged)::int else 0 end)),
      'since', o.since,
      'published', coalesce(o.published, 0),
      'rented', coalesce(r.rented, 0),
      'cancel_rate', case when coalesce(r.engaged, 0) > 0 then round(100.0 * r.cancelled / r.engaged)::int end,
      'removed', coalesce(o.removed, 0),
      'declared', d.declared)), '{}'::jsonb)
  from listings l
  join o on o.tel = l.owner_tel
  left join r on r.tel = l.owner_tel
  left join d on d.listing_id = l.id
  where l.demo = false and l.status = 'published';
$$;
revoke all on function public.trust_scores() from public;
grant execute on function public.trust_scores() to anon, authenticated;
