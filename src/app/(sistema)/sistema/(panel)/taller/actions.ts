"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { normalizarDocumentoCliente } from "@/lib/sistema/documentos-cliente";

const km = z.coerce.number().int().min(0).max(5_000_000);
const notes = z.string().trim().max(2000);
const vehicle = z
  .object({
    cliente_id: z.union([z.uuid(), z.literal("")]),
    nombre: z.string().trim().max(120).default(""),
    documento: z.string().trim().max(25).default(""),
    telefono: z.string().trim().max(25).default(""),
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
  .refine((data) =>
    Boolean(
      data.cliente_id ||
      data.nombre.length >= 2 ||
      normalizarDocumentoCliente(data.documento),
    ),
  );
const ingress = z.object({
  vehiculo_id: z.uuid(),
  kilometraje: km,
  combustible: z.enum(["vacío", "1/4", "1/2", "3/4", "lleno"]),
  observaciones: notes,
});
const id = z.uuid();
const transition = z.discriminatedUnion("estado", [
  z.object({
    id,
    estado: z.literal("cotizado"),
    descripcion: z.string().trim().min(2).max(1000),
    subtotal: z.string().regex(/^\d{1,9}(?:\.\d{1,2})?$/),
  }),
  z.object({ id, estado: z.literal("aprobado") }),
  z.object({
    id,
    estado: z.literal("en_proceso"),
    operador_id: id,
    instrucciones: z.string().trim().min(2).max(1000),
    garantia_dias: z.coerce.number().int().min(0).max(3650),
  }),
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
  const data = vehicle.safeParse(Object.fromEntries(form));
  if (!data.success)
    redirect("/sistema/taller?registro=1&error=datos#registro-vehiculo");
  const result = await client.rpc("registrar_vehiculo", { p: data.data });
  if (result.error) {
    const errores: Record<string, string> = {
      SF001: "documento-duplicado",
      SF002: "cliente-inactivo",
      SF003: "nombre-requerido",
    };
    const error = errores[result.error.code] ?? "1";
    redirect(`/sistema/taller?registro=1&error=${error}#registro-vehiculo`);
  }
  redirect("/sistema/taller/vehiculo/" + result.data);
}

export async function buscarPropietariosPorDocumento(value: string) {
  const { client, profile } = await requireAccess();
  if (profile.rol !== "admin" && profile.rol !== "vendedor")
    return { estado: "error" } as const;
  const documento =
    typeof value === "string" && value.length <= 25
      ? normalizarDocumentoCliente(value)
      : null;
  if (!documento) return { estado: "invalido" } as const;

  const result = await client
    .from("clientes")
    .select("id,nombre,documento,activo")
    .eq("documento_normalizado", documento)
    .order("nombre")
    .order("id")
    .limit(25);
  if (result.error) return { estado: "error" } as const;
  return { estado: "consultado", propietarios: result.data } as const;
}
export async function enter(form: FormData) {
  const { client } = await requireAccess();
  const data = ingress.safeParse(Object.fromEntries(form));
  if (!data.success) redirect("/sistema/taller?error=1");
  const result = await client.rpc("ingresar_visita", { p: data.data });
  if (result.error)
    redirect("/sistema/taller/vehiculo/" + data.data.vehiculo_id + "?error=1");
  redirect("/sistema/taller/visita/" + result.data);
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
