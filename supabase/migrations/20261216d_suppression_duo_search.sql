-- Suppression définitive de Duo Search : dépendances retirées, puis fonctions, tables et données.
do $$
declare def text; n text;
begin
  -- admin_dump : plus de clé « groups »
  def := pg_get_functiondef('public.admin_dump()'::regprocedure);
  n := regexp_replace(def, E'\\n    ''groups'', coalesce\\(\\(select jsonb_agg.*?from public\\.groups g\\), ''\\[\\]''::jsonb\\),', '');
  if n <> def then execute n; end if;
  -- resa_view : plus de référence aux membres de groupe
  def := pg_get_functiondef('private.resa_view(text, text)'::regprocedure);
  n := replace(def, 'exists (select 1 from public.group_members where tel = p_tel)', 'false');
  n := replace(n, '(select count(*) from public.group_members gm where gm.group_id = (select group_id from public.group_members where tel = r.tenant_tel))', '1');
  if n <> def then execute n; end if;
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
    and p.proname in ('group_accept','group_create','group_join','group_leave','group_mine','group_prefs','group_update','group_view','group_split_ok') loop
    execute format('drop function %s', f);
  end loop;
end $$;

drop table if exists public.group_members;
drop table if exists public.groups;
