import type { PGlite } from "@electric-sql/pglite";
export async function createAuthFixture(db: PGlite) {
  await db.exec(`
 create schema auth;
 grant usage on schema auth to authenticated;
 create table auth.users (id uuid primary key, encrypted_password text);
 create function auth.uid() returns uuid language sql stable as $$
   select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
 $$;
 create function auth.jwt() returns jsonb language sql stable as $$
   select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
 $$;`);
}
