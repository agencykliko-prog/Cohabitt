-- Inscription / connexion : numéro + adresse e-mail, code à 6 chiffres généré par Supabase
-- (fonction send-otp) et affiché à l'écran.

alter table public.accounts add column if not exists email text
  check (email is null or (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
create unique index if not exists accounts_email_key on public.accounts (lower(email)) where email is not null;

-- Le compte renvoyé au site contient l'e-mail (seulement pour la personne connectée)
create or replace function private.account_get_internal(p_tel text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when a.tel is null then null else jsonb_build_object('tel', a.tel, 'prenom', a.prenom, 'email', a.email, 'role', a.role,
    'suspended', a.suspended, 'since', extract(epoch from a.created_at) * 1000, 'wallet', private.wallet_json(a.tel)) end
  from (select 1) x left join public.accounts a on a.tel = p_tel;
$$;

-- Création du compte (après vérification du code) ou rattachement de l'e-mail à un ancien compte qui n'en a pas
drop function if exists public.account_upsert(text, text, text);
create or replace function public.account_upsert(p_session text, p_prenom text default null, p_role text default null, p_email text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t text := private.session_tel(p_session);
        e text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
  if e is not null and e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email'; end if;
  if e is not null and exists (select 1 from public.accounts where lower(email) = e and tel <> t) then raise exception 'email_taken'; end if;
  if p_prenom is not null and char_length(trim(p_prenom)) >= 2 then
    insert into public.accounts (tel, prenom, role, email) values (t, left(trim(p_prenom), 40), coalesce(p_role, 'locataire'), e)
      on conflict (tel) do update set prenom = public.accounts.prenom, email = coalesce(public.accounts.email, excluded.email);
  elsif e is not null then
    update public.accounts set email = e where tel = t and email is null;
  end if;
  return private.account_get_internal(t);
end $$;
revoke all on function public.account_upsert(text, text, text, text) from public;
grant execute on function public.account_upsert(text, text, text, text) to anon, authenticated, service_role;
