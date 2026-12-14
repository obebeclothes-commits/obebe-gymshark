-- Copia recuperable (cifrada con AES-GCM desde la Edge Function) de la contraseña de usuarios mayoreo.
-- Solo service_role puede leer/escribir; anon y authenticated no tienen acceso.
create table if not exists public.admin_mayoreo_credenciales (
  user_id uuid primary key references auth.users (id) on delete cascade,
  password_cifrada text not null,
  updated_at timestamptz not null default now()
);

alter table public.admin_mayoreo_credenciales enable row level security;
revoke all on table public.admin_mayoreo_credenciales from anon, authenticated;
grant all on table public.admin_mayoreo_credenciales to service_role;
