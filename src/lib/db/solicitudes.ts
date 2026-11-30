import type { z } from "zod";
import type { appointment } from "@/lib/cita";

type RequestData = Omit<z.infer<typeof appointment>, "sitio" | "token">;
export async function storeAppointment(data: RequestData) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return true;
  const response = await fetch(new URL("/rest/v1/solicitudes_cita", url), {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(5000),
  });
  return response.ok;
}
