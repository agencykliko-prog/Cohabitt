-- Supabase / PostgreSQL : déclenche l'envoi directement depuis la base,
-- sans toucher au code de l'application. Nécessite l'extension pg_net.
create extension if not exists pg_net;

-- Stockez l'URL et le secret dans Vault (Project Settings > Vault) :
--   select vault.create_secret('https://wa.votre-saas.com', 'wa_bridge_url');
--   select vault.create_secret('VOTRE_WEBHOOK_SECRET', 'wa_bridge_secret');

create or replace function public.notify_whatsapp_channel()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  bridge_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'wa_bridge_url');
  bridge_secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'wa_bridge_secret');
begin
  -- Adaptez les noms de colonnes à votre table
  perform net.http_post(
    url := bridge_url || '/webhook/annonce',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || bridge_secret),
    body := jsonb_build_object(
      'id', new.id,
      'titre', new.titre,
      'description', new.description,
      'prix', new.prix,
      'ville', new.ville,
      'quartier', new.quartier,
      'url', 'https://votre-saas.com/annonces/' || new.id,
      'image', new.image_url
    )
  );
  return new;
end;
$$;

-- Publication à la création d'une annonce déjà active…
create trigger annonces_whatsapp_insert
after insert on public.annonces
for each row when (new.statut = 'publiee')
execute function public.notify_whatsapp_channel();

-- …ou quand une annonce passe en « publiée » après modération
create trigger annonces_whatsapp_update
after update of statut on public.annonces
for each row when (old.statut is distinct from 'publiee' and new.statut = 'publiee')
execute function public.notify_whatsapp_channel();
