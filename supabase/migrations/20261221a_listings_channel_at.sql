-- Diffusion dans la chaîne WhatsApp en 1 clic depuis le centre de contrôle (fonction channel-broadcast)
alter table public.listings add column if not exists channel_at timestamptz;
comment on column public.listings.channel_at is 'Date de diffusion de l''annonce dans la chaîne WhatsApp (fonction channel-broadcast)';
