"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";

const km = z.coerce.number().int().min(0).max(5_000_000);
const notes = z.string().trim().max(2000);
const vehicle = z
  .object({
    cliente_id: z.union([z.uuid(), z.literal("")]),
    nombre: z.string().trim().max(120),
    documento: z.string().trim().max(25),
    telefono: z.string().trim().max(25),
    placa: z
      .string()
      .trim()
      .toUpperCase()
      .transform((s) => s.replace(/[- ]/g, ""))
      .pipe(z.string().regex(/^[A-Z0-9]{5,10}$/)),
    marca: z.string().trim().min(1).max(80),
    modelo: z.string().trim().min(1).max(80),
    kilometraje: km,
    anio: z.union([z.literal(""), z.coerce.number().int().min(1900).max(2100)]),
    color: z.string().trim().max(40),
    vin: z.string().trim().max(40),
  })
  .refine((data) => data.cliente_id || data.nombre.length >= 2);
const ingress = z.object({
  vehiculo_id: z.uuid(),
  kilometraje: km,
  combustible: z.enum(["vacío", "1/4", "1/2", "3/4", "lleno"]),
  observaciones: notes,
});
const id = z.uuid();
const transition = z.discriminatedUnion("estado", [
  z.object({ id, estado: z.literal("listo") }),
  z.object({
    id,
    estado: z.literal("entregado"),
    kilometraje: km,
    observaciones: notes,
  }),
]);
export async function register(form: FormData) {
  const { client } = await requireAccess();
  const quoting = form.get("cotizar") === "1";
  const retry = quoting
    ? "/sistema/taller?error=1&registro=1&cotizar=1#registro-vehiculo"
    : "/sistema/taller?error=1";
  const data = vehicle.safeParse(Object.fromEntries(form));
  if (!data.success) redirect(retry);
  const result = await client.rpc("registrar_vehiculo", { p: data.data });
  if (result.error) redirect(retry);
  redirect(
    "/sistema/taller/vehiculo/" +
      result.data +
      (quoting ? "?cotizar=1#registrar-ingreso" : ""),
  );
}
export async function enter(form: FormData) {
  const { client } = await requireAccess();
  const data = ingress.safeParse(Object.fromEntries(form));
  if (!data.success) redirect("/sistema/taller?error=1");
  const result = await client.rpc("ingresar_visita", { p: data.data });
  const quoting = form.get("cotizar") === "1";
  if (result.error)
    redirect(
      "/sistema/taller/vehiculo/" +
        data.data.vehiculo_id +
        (quoting ? "?error=1&cotizar=1#registrar-ingreso" : "?error=1"),
    );
  redirect(
    quoting
      ? "/sistema/cotizaciones/nueva?visita=" + result.data
      : "/sistema/taller/visita/" + result.data,
  );
}
export async function advance(form: FormData) {
  const { client, profile } = await requireAccess();
  const origin =
    profile.rol === "mecanico" ? "/sistema/taller" : "/sistema/taller/visita/";
  const data = transition.safeParse(Object.fromEntries(form));
  if (!data.success) redirect("/sistema/taller?error=1");
  const result = await client.rpc("avanzar_visita", { p: data.data });
  const location = profile.rol === "mecanico" ? origin : origin + data.data.id;
  redirect(location + (result.error ? "?error=1" : ""));
}

export async function startOrder(form: FormData) {
  const { client } = await requireAccess();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) redirect("/sistema/taller");
  const r = await client.rpc("iniciar_orden_erp", { documento: id.data });
  redirect(
    "/sistema/taller/orden/" +
      id.data +
      (r.error
        ? r.error.message.includes("Cierra el acta")
          ? "?error=acta"
          : /Stock insuficiente|Material sin saldo|Material o almacén|Almacén de consumo|Saldo sin costo|apertura histórica/.test(
                r.error.message,
              )
            ? "?error=materiales"
            : "?error=1"
        : ""),
  );
}
export async function cancelOrder(form: FormData) {
  const { client } = await requireAccess(true);
  const p = z
    .object({ id: z.uuid(), motivo: z.string().trim().min(2).max(500) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) redirect("/sistema/taller?error=1");
  const r = await client.rpc("cancelar_orden_erp", {
    documento: p.data.id,
    motivo: p.data.motivo,
  });
  redirect(
    "/sistema/taller/orden/" +
      p.data.id +
      (r.error
        ? r.error.message.includes("movimientos de stock")
          ? "?error=stock"
          : "?error=1"
        : ""),
  );
}

export async function reverseAndCancel(form: FormData) {
  const { client } = await requireAccess(true);
  const p = z
    .object({ id: z.uuid(), motivo: z.string().trim().min(2).max(500) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) redirect("/sistema/taller?error=1");
  const r = await client.rpc("revertir_y_cancelar_orden_erp", {
    p_orden: p.data.id,
    p_motivo: p.data.motivo,
  });
  redirect(
    "/sistema/taller/orden/" +
      p.data.id +
      (r.error ? "?error=conciliacion" : ""),
  );
}
