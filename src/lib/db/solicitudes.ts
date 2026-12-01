import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { z } from "zod";
import type { appointment } from "@/lib/cita";

type RequestData = Omit<z.infer<typeof appointment>, "sitio" | "token">;

export async function storeAppointment(data: RequestData) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return true;
  const database = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const result = await database
    .from("solicitudes_cita")
    .insert(data)
    .abortSignal(AbortSignal.timeout(5000));
  return !result.error;
}
