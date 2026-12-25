-- Cadeau de Noël 2026 : toutes les annonces publiées sont offertes (plus de limite de 2 par compte), tous profils confondus.
-- La fin ne change pas : le 31 décembre 2026 à minuit (Abidjan = UTC), le droit tombe à 0 et les tarifs normaux reprennent seuls.
-- « free » très grand = sans limite : le site n'affiche pas ce nombre.
create or replace function private.gift_conf()
returns table (free int, ends timestamptz, label text)
language sql immutable set search_path to '' as $$
  select 1000000, timestamptz '2027-01-01 00:00:00+00', 'Cadeau de Noël'::text
$$;
