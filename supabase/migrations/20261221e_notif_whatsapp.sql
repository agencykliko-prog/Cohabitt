-- Notifications aussi envoyées par WhatsApp (fonction « wa-notify », via Whapi.Cloud).
-- À l'insertion d'une notification d'un type retenu, la base appelle wa-notify avec son identifiant.
-- wa-notify relit la notification dans la base, l'envoie une seule fois au numéro de son destinataire
-- et note l'heure d'envoi (wa_at). Le navigateur n'intervient pas.
alter table public.notifications add column if not exists wa_at timestamptz;

create or replace function private.trg_notif_whatsapp() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('verify_docs') then
    perform net.http_post(
      url := 'https://nwavbauqfmgliknjowwa.supabase.co/functions/v1/wa-notify',
      body := jsonb_build_object('id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 10000);
  end if;
  return new;
exception when others then
  return new;   -- un envoi WhatsApp impossible ne doit jamais bloquer la publication
end $$;
drop trigger if exists notif_whatsapp on public.notifications;
create trigger notif_whatsapp after insert on public.notifications for each row execute function private.trg_notif_whatsapp();
