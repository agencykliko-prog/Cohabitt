-- Photos des administrateurs : petite image (JPEG/PNG/WebP redimensionnée dans le navigateur,
-- environ 200 × 200 px) enregistrée en data URL dans la table admins. Chaque admin gère la sienne.
alter table public.admins add column if not exists photo text
  check (photo is null or (char_length(photo) <= 300000 and photo ~ '^data:image/(jpeg|png|webp);base64,'));

create or replace function public.admin_set_photo(p_photo text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me text := lower((select auth.jwt() ->> 'email'));
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_photo is not null and (char_length(p_photo) > 300000 or p_photo !~ '^data:image/(jpeg|png|webp);base64,') then
    raise exception 'bad_photo';
  end if;
  update public.admins set photo = p_photo where email = me;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.admin_set_photo(text) from public, anon;
grant execute on function public.admin_set_photo(text) to authenticated;
