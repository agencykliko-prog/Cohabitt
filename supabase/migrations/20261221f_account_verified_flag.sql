-- Compte : indicateur « verified » (pièce d'identité vérifiée) pour le badge orange « Compte certifié »
create or replace function private.account_get_internal(p_tel text)
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select case when a.tel is null then null else jsonb_build_object('tel', a.tel, 'prenom', a.prenom, 'email', a.email, 'role', a.role,
    'suspended', a.suspended, 'since', extract(epoch from a.created_at) * 1000, 'wallet', private.wallet_json(a.tel),
    'verified', a.id_status = 'verified') end
  from (select 1) x left join public.accounts a on a.tel = p_tel;
$function$;
