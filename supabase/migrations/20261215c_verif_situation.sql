-- Vérifications : renvoie la situation déclarée à la publication (occupation pour une chambre,
-- propriétaire / mandataire pour un logement entier) afin de présélectionner le justificatif.
create or replace function public.verif_mine(p_session text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t text := private.session_tel(p_session);
begin
  return jsonb_build_object(
    'identity', (select id_status from public.accounts where tel = t),
    'identity_note', (select note from public.verifications where tel = t and kind = 'identity' order by created_at desc limit 1),
    'listings', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'kind', l.kind, 'trust', l.trust,
        'declared', case when l.kind = 'coloc' then l.data ->> 'occupation' else l.data ->> 'ownerStatus' end,
        'note', (select v.note from public.verifications v where v.listing_id = l.id order by v.created_at desc limit 1)))
      from public.listings l where l.owner_tel = t and l.status = 'published' and l.kind <> 'recherche'), '[]'::jsonb));
end $$;
