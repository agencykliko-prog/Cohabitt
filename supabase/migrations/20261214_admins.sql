-- Cohabitt — accès au centre de contrôle (appliqué sur le projet Supabase « cohabitt », Paris)
create table public.admins (
  email      text primary key check (email = lower(email)),
  name       text not null,
  initials   text,
  role       text not null default 'Administrateur',
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
create policy "Lecture de sa propre fiche admin"
  on public.admins for select to authenticated
  using (email = lower((select auth.jwt() ->> 'email')));
revoke all on public.admins from anon, authenticated;
grant select on public.admins to authenticated;

-- « L'utilisateur connecté est-il admin ? » pour les futures règles RLS (hors API publique)
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a where a.email = lower((select auth.jwt() ->> 'email')));
$$;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

insert into public.admins (email, name, initials) values ('admin@cohabitt.ci', 'Kouadio D.', 'KD');
