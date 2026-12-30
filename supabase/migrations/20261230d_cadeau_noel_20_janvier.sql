-- Cadeau de Noël prolongé jusqu'au 20 janvier 2027 inclus (Abidjan = UTC).
create or replace function private.gift_conf()
returns table(free integer, ends timestamptz, label text)
language sql immutable set search_path to '' as $$
  select 1000000, timestamptz '2027-01-21 00:00:00+00', 'Cadeau de Noël'::text
$$;
