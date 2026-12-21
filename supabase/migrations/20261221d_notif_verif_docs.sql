-- Après chaque annonce publiée : notification invitant l'annonceur à envoyer ses documents
-- (Mon compte → Vérifications) pour que son compte soit vérifié et certifié.
--   · propriétaire (location) : pièce d'identité + titre de propriété ou mandat
--   · occupant qui cherche un colocataire (coloc) : pièce d'identité + droit d'accueillir un colocataire
--   · personne qui cherche un logement (recherche) : pièce d'identité
-- Rien n'est demandé deux fois : la pièce d'identité déjà reçue (en attente) ou vérifiée n'est pas redemandée.
create or replace function private.trg_listing_new() returns trigger language plpgsql security definer set search_path = public as $$
declare a search_alerts; ids text; need_id boolean; body text;
begin
  if new.demo or new.status <> 'published' then return new; end if;
  perform private.notify(new.owner_tel, 'listing_published', 'Annonce publiée',
    '« ' || new.title || ' » est en ligne pour 30 jours. Elle sera aussi diffusée sur la chaîne WhatsApp.', new.id, 'published:' || new.id);

  -- Vérification et certification du compte
  ids := (select id_status from accounts where tel = new.owner_tel);
  need_id := coalesce(ids, 'none') not in ('verified', 'pending');
  body := case
    when new.kind = 'recherche' then
      case when need_id then 'Ajoutez votre pièce d’identité dans Mon compte → Vérifications : votre compte sera vérifié et certifié, et les annonceurs vous feront confiance plus vite.' end
    when new.kind = 'coloc' then
      (case when need_id then 'Ajoutez votre pièce d’identité et ' else 'Ajoutez ' end) ||
      'un justificatif de votre droit d’accueillir un colocataire (bail, accord écrit du propriétaire) dans Mon compte → Vérifications : votre compte et votre annonce seront vérifiés et certifiés.'
    else
      (case when need_id then 'Ajoutez votre pièce d’identité et ' else 'Ajoutez ' end) ||
      'votre titre de propriété ou mandat de gestion dans Mon compte → Vérifications : votre compte et votre annonce seront vérifiés et certifiés.'
  end;
  if body is not null then
    perform private.notify(new.owner_tel, 'verify_docs', 'Faites vérifier votre compte', body, 'account:verif', 'verif:' || new.id);
  end if;

  for a in select * from search_alerts where tel is distinct from new.owner_tel loop
    if private.alert_match(a, new) then
      perform private.notify(a.tel, 'alert_match', 'Nouvelle annonce pour votre recherche',
        '« ' || new.title || ' » · ' || coalesce(nullif(new.commune, ''), new.ville) || ' · ' || private.fcfa(private.listing_per(new)) || ' / pers. / mois.', new.id, 'match:' || a.id || ':' || new.id);
    end if;
  end loop;
  return new;
end $$;
