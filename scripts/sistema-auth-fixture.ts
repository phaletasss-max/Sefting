import type { PGlite } from "@electric-sql/pglite";
export async function createAuthFixture(db: PGlite) {
  await db.exec(`
 create schema auth;
 grant usage on schema auth to authenticated;
 create table auth.users (id uuid primary key, encrypted_password text);
 -- Factores de verificación en dos pasos de Supabase Auth (columnas mínimas).
 create table auth.mfa_factors (id uuid primary key default gen_random_uuid(),
   user_id uuid not null references auth.users(id) on delete cascade,
   factor_type text not null default 'totp', status text not null default 'verified');
 create function auth.uid() returns uuid language sql stable as $$
   select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
 $$;
 create function auth.jwt() returns jsonb language sql stable as $$
   select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
 $$;`);
  await createStorageFixture(db);
}

/**
 * Esquema mínimo de Supabase Storage (buckets y objetos con RLS). Una subida desde la app se
 * simula insertando en storage.objects con el rol del usuario, así se aplican las políticas.
 */
export async function createStorageFixture(db: PGlite) {
  await db.exec(`
 create schema storage;
 grant usage on schema storage to authenticated, anon, service_role;
 create table storage.buckets (
   id text primary key, name text not null unique, owner uuid, public boolean default false,
   file_size_limit bigint, allowed_mime_types text[],
   created_at timestamptz default now(), updated_at timestamptz default now()
 );
 create table storage.objects (
   id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
   name text, owner uuid, owner_id text, metadata jsonb,
   created_at timestamptz default now(), updated_at timestamptz default now(),
   unique (bucket_id, name)
 );
 alter table storage.buckets enable row level security;
 alter table storage.objects enable row level security;
 grant select on storage.buckets to authenticated;
 grant select, insert, update, delete on storage.objects to authenticated;`);
}
