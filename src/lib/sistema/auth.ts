import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { rutaPermitidaAlmacen } from "./menu";
import { faltaCodigo } from "./verificacion";
import type { roles } from "./schema";

export async function authClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const jar = await cookies();
  return createServerClient(url, key, {
    cookieOptions: {
      name: "sefting-sistema",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
    cookies: {
      getAll: () => jar.getAll(),
      setAll(items) {
        try {
          for (const item of items)
            jar.set(item.name, item.value, { ...item.options, httpOnly: true });
        } catch {
          /* Proxy refreshes cookies during reads. */
        }
      },
    },
  });
}
export type Profile = {
  id: string;
  nombre: string;
  rol: (typeof roles)[number];
  activo: boolean;
  debe_cambiar_password: boolean;
  sede_id: string | null;
  max_descuento: number;
  exige_2fa: boolean;
  es_raiz: boolean;
};
export const session = cache(async () => {
  const client = await authClient();
  if (!client) return null;
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return null;
  const { data } = await client
    .from("perfiles")
    .select(
      "id,nombre,rol,activo,debe_cambiar_password,sede_id,max_descuento,exige_2fa,es_raiz",
    )
    .eq("id", user.id)
    .maybeSingle();
  if (!data?.activo) return null;
  const { data: assurance } =
    await client.auth.mfa.getAuthenticatorAssuranceLevel();
  return {
    client,
    user,
    profile: data as Profile,
    aal: assurance?.currentLevel,
    // «aal2» si la cuenta tiene verificación en dos pasos activa (PT-11.5).
    aalSiguiente: assurance?.nextLevel,
  };
});
export async function requireAccess(admin = false) {
  const state = await session();
  if (!state) redirect("/sistema/login");
  if (state.profile.debe_cambiar_password) redirect("/sistema/contrasena");
  if (
    faltaCodigo(
      state.profile.rol,
      state.aal,
      state.aalSiguiente,
      state.profile.exige_2fa,
    )
  )
    redirect("/sistema/mfa");
  if (admin && state.profile.rol !== "admin") redirect("/sistema");
  if (state.profile.rol === "almacen") {
    // PT-31.1: almacén solo entra a stock, productos y recepción de compras.
    // El proxy pone la ruta pedida; sin ella no se adivina: se niega.
    const ruta = (await headers()).get("x-sefting-ruta");
    if (!ruta) notFound();
    if (!rutaPermitidaAlmacen(ruta)) redirect("/sistema/inventario");
  }
  return state;
}
