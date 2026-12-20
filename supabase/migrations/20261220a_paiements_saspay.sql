-- Paiements via SasPay : prestataire de chaque paiement (wave par défaut, saspay pour les nouveaux)
alter table public.payments add column if not exists provider text not null default 'wave' check (provider in ('wave','saspay'));
create index if not exists payments_pending_saspay_idx on public.payments (created_at) where status = 'pending' and provider = 'saspay';
