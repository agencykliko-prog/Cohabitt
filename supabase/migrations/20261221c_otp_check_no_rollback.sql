-- otp_check : les refus (code faux, bloqué, expiré, autre inscription) sont renvoyés dans la réponse
-- au lieu de lever une erreur. Une erreur annulait la transaction, donc aussi le compteur d'essais :
-- le nombre d'essais n'était pas réellement limité. Désormais chaque essai faux est enregistré,
-- et le code est invalidé au 3e.
create or replace function public.otp_check(p_tel text, p_code text, p_flow uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.otp_codes; tok text; c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
        k text := (select value from private.app_secrets where name = 'otp_pepper');
begin
  perform private.check_tel(p_tel);
  select * into o from public.otp_codes where tel = p_tel for update;
  if not found or o.code_hash = '' or o.salt is null or o.expires_at < now() then
    return jsonb_build_object('error', 'otp_expired');
  end if;
  if p_flow is null or o.flow_id is distinct from p_flow then
    return jsonb_build_object('error', 'otp_flow');
  end if;
  if o.attempts >= 3 then
    update public.otp_codes set code_hash = '', salt = null, flow_id = null where tel = p_tel;
    return jsonb_build_object('error', 'otp_locked');
  end if;
  if o.code_hash <> encode(extensions.hmac(p_tel || ':' || o.flow_id::text || ':' || c || ':' || o.salt, k, 'sha256'), 'hex') then
    if o.attempts + 1 >= 3 then
      update public.otp_codes set attempts = 3, code_hash = '', salt = null, flow_id = null where tel = p_tel;   -- code invalidé
      return jsonb_build_object('error', 'otp_locked');
    end if;
    update public.otp_codes set attempts = attempts + 1 where tel = p_tel;
    return jsonb_build_object('error', 'otp_wrong', 'left', 2 - o.attempts);
  end if;
  -- Code juste : supprimé immédiatement (usage unique), puis ouverture de la session
  delete from public.otp_codes where tel = p_tel;
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.sessions (token_hash, tel, expires_at) values (encode(extensions.digest(tok, 'sha256'), 'hex'), p_tel, now() + interval '30 days');
  delete from public.sessions where expires_at < now();
  return jsonb_build_object('session', tok, 'tel', p_tel, 'account', private.account_get_internal(p_tel));
end $$;
