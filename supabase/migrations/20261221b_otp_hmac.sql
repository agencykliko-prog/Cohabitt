-- Code de confirmation renforcé :
--   * alphanumérique, valable 5 minutes, à usage unique (supprimé après validation)
--   * 3 essais au plus, puis code invalidé
--   * jamais stocké en clair : HMAC-SHA256 avec une clé secrète du serveur (« poivre ») et un sel aléatoire par code
--   * lié à l'identifiant de l'inscription en cours (flow_id), renvoyé au navigateur avec la demande de code
-- Le code est généré et vérifié uniquement côté serveur (fonction send-otp + base de données).

create table if not exists private.app_secrets (name text primary key, value text not null);
revoke all on private.app_secrets from public, anon, authenticated;
insert into private.app_secrets (name, value)
  values ('otp_pepper', encode(extensions.gen_random_bytes(32), 'hex'))
  on conflict (name) do nothing;

alter table public.otp_codes add column if not exists salt text;
alter table public.otp_codes add column if not exists flow_id uuid;

-- Enregistre un nouveau code (appelée seulement par la fonction serveur send-otp, rôle service)
create or replace function public.otp_issue(p_tel text, p_code text, p_minutes integer default 5)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s text := encode(extensions.gen_random_bytes(16), 'hex');
        f uuid := gen_random_uuid();
        k text := (select value from private.app_secrets where name = 'otp_pepper');
begin
  perform private.check_tel(p_tel);
  if p_code !~ '^[A-Z0-9]{6,8}$' then raise exception 'bad_code'; end if;
  update public.otp_codes
     set code_hash = encode(extensions.hmac(p_tel || ':' || f::text || ':' || p_code || ':' || s, k, 'sha256'), 'hex'),
         salt = s, flow_id = f, attempts = 0,
         expires_at = now() + make_interval(mins => least(greatest(p_minutes, 1), 10))
   where tel = p_tel;
  if not found then raise exception 'no_row'; end if;
  return f;
end $$;
revoke all on function public.otp_issue(text, text, integer) from public, anon, authenticated;
grant execute on function public.otp_issue(text, text, integer) to service_role;

-- Vérifie le code : usage unique, 3 essais, lié à l'inscription en cours
drop function if exists public.otp_check(text, text);
create or replace function public.otp_check(p_tel text, p_code text, p_flow uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.otp_codes; tok text; c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
        k text := (select value from private.app_secrets where name = 'otp_pepper');
begin
  perform private.check_tel(p_tel);
  select * into o from public.otp_codes where tel = p_tel for update;
  if not found or o.code_hash = '' or o.salt is null or o.expires_at < now() then raise exception 'otp_expired'; end if;
  if p_flow is null or o.flow_id is distinct from p_flow then raise exception 'otp_flow'; end if;
  if o.attempts >= 3 then
    update public.otp_codes set code_hash = '', salt = null, flow_id = null where tel = p_tel;
    raise exception 'otp_locked';
  end if;
  if o.code_hash <> encode(extensions.hmac(p_tel || ':' || o.flow_id::text || ':' || c || ':' || o.salt, k, 'sha256'), 'hex') then
    if o.attempts + 1 >= 3 then
      update public.otp_codes set attempts = 3, code_hash = '', salt = null, flow_id = null where tel = p_tel;   -- code invalidé
      raise exception 'otp_locked';
    end if;
    update public.otp_codes set attempts = attempts + 1 where tel = p_tel;
    raise exception 'otp_wrong:%', 2 - o.attempts;
  end if;
  -- Code juste : supprimé immédiatement (usage unique), puis ouverture de la session
  delete from public.otp_codes where tel = p_tel;
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.sessions (token_hash, tel, expires_at) values (encode(extensions.digest(tok, 'sha256'), 'hex'), p_tel, now() + interval '30 days');
  delete from public.sessions where expires_at < now();
  return jsonb_build_object('session', tok, 'tel', p_tel, 'account', private.account_get_internal(p_tel));
end $$;
revoke all on function public.otp_check(text, text, uuid) from public;
grant execute on function public.otp_check(text, text, uuid) to anon, authenticated, service_role;
