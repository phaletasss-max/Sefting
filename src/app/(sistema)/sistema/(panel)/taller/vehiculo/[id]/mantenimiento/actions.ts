"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

const target = "/sistema/taller/vehiculo/";
const vehicle = z.uuid();
const plan = z
  .object({
    vehiculo: vehicle,
    visita: z.uuid(),
    detalle: z.string().trim().min(2).max(1000),
    siguiente_km: z.union([
      z.literal("").transform(() => null),
      z.coerce.number().int().min(1).max(5_000_000),
    ]),
    siguiente_fecha: z.union([
      z.literal("").transform(() => null),
      z.iso.date(),
    ]),
  })
  .refine(
    (value) => value.siguiente_km !== null || value.siguiente_fecha !== null,
  );
export async function programar(form: FormData) {
  const { client, profile } = await requireAccess();
  const id = vehicle.safeParse(form.get("vehiculo"));
  if (!id.success) redirect("/sistema/taller");
  const path = target + id.data + "/mantenimiento";
  const data = plan.safeParse(Object.fromEntries(form));
  if (!data.success || !["admin", "vendedor"].includes(profile.rol))
    redirect(path + "?error=1");
  const { vehiculo, visita, ...schedule } = data.data;
  const visit = await client
    .from("visitas")
    .select("id")
    .eq("id", visita)
    .eq("vehiculo_id", vehiculo)
    .maybeSingle();
  if (!visit.data) redirect(path + "?error=1");
  const result = await client.rpc("programar_mantenimiento", {
    visita,
    ...schedule,
  });
  redirect(path + (result.error ? "?error=1" : ""));
}
export async function resolver(form: FormData) {
  const { client, profile } = await requireAccess();
  const id = vehicle.safeParse(form.get("vehiculo"));
  if (!id.success) redirect("/sistema/taller");
  const path = target + id.data + "/mantenimiento";
  const record = z
    .object({
      registro: z.uuid(),
      nuevo_estado: z.enum(["atendido", "anulado"]),
    })
    .safeParse(Object.fromEntries(form));
  if (!record.success || !["admin", "vendedor"].includes(profile.rol))
    redirect(path + "?error=1");
  const item = await client
    .from("mantenimientos")
    .select("id")
    .eq("id", record.data.registro)
    .eq("vehiculo_id", id.data)
    .maybeSingle();
  if (!item.data) redirect(path + "?error=1");
  const result = await client.rpc("resolver_mantenimiento", record.data);
  redirect(path + (result.error ? "?error=1" : ""));
}
