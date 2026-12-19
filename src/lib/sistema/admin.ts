import "server-only";
import { createClient } from "@supabase/supabase-js";
import { problemaClave, type ProblemaClave } from "./clave-servicio";

export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key || problemaClave(key)) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Prueba la clave con una consulta que no cambia nada; null si funciona. */
export async function revisarClaveServicio(): Promise<ProblemaClave | null> {
  const problema = problemaClave(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (problema) return problema;
  const admin = adminClient();
  if (!admin) return "falta";
  const { error } = await admin.rpc("consultar_invitacion_cuenta_servicio", {
    p_huella: "",
  });
  return error ? "rechazada" : null;
}
