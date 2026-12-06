"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { accesoAccion } from "@/lib/sistema/acceso-accion";
import { registrarDenegado } from "@/lib/sistema/permisos";

export type EstadoAlmacen = {
  error: string;
  ok: string;
  valores: Record<string, string>;
};

const opcional = z
  .union([z.uuid(), z.literal("")])
  .transform((valor) => valor || null);
const datosAlmacen = z.object({
  id: z.uuid(),
  nuevo: z.enum(["si", "no"]),
  codigo: z.string().trim().max(40).default(""),
  nombre: z.string().trim().min(2).max(80),
  sede: opcional,
  responsable: opcional,
});

const mensaje = (error: { code?: string; message: string }) =>
  error.code === "22023" || error.code === "42501"
    ? error.message
    : "No se pudo guardar el almacén. Inténtalo de nuevo.";

export async function guardarAlmacen(
  _anterior: EstadoAlmacen,
  formulario: FormData,
): Promise<EstadoAlmacen> {
  const { client } = await accesoAccion("almacen.gestionar");
  const valores = Object.fromEntries(
    [...formulario.entries()].map(([k, v]) => [k, String(v)]),
  );
  const datos = datosAlmacen.safeParse(valores);
  if (!datos.success)
    return {
      error:
        "Revisa el código (letras, números, punto o guion) y el nombre (2 a 80 caracteres).",
      ok: "",
      valores,
    };
  const d = datos.data;
  const { error } =
    d.nuevo === "si"
      ? await client.rpc("crear_almacen_erp", {
          p_id: d.id,
          p_codigo: d.codigo,
          p_nombre: d.nombre,
          p_sede: d.sede,
          p_responsable: d.responsable,
        })
      : await client.rpc("editar_almacen_erp", {
          p_id: d.id,
          p_nombre: d.nombre,
          p_sede: d.sede,
          p_responsable: d.responsable,
        });
  if (error) await registrarDenegado(client, error);
  if (error) return { error: mensaje(error), ok: "", valores };
  revalidatePath("/sistema/inventario/almacenes");
  return { error: "", ok: "Almacén guardado.", valores };
}

export async function cambiarEstadoAlmacen(
  _anterior: EstadoAlmacen,
  formulario: FormData,
): Promise<EstadoAlmacen> {
  const { client } = await accesoAccion("almacen.gestionar");
  const datos = z
    .object({ id: z.uuid(), activo: z.enum(["si", "no"]) })
    .safeParse(Object.fromEntries(formulario));
  if (!datos.success)
    return { error: "Solicitud inválida.", ok: "", valores: {} };
  const { error } = await client.rpc("cambiar_estado_almacen_erp", {
    p_id: datos.data.id,
    p_activo: datos.data.activo === "si",
  });
  if (error) await registrarDenegado(client, error);
  if (error) return { error: mensaje(error), ok: "", valores: {} };
  revalidatePath("/sistema/inventario/almacenes");
  return {
    error: "",
    ok:
      datos.data.activo === "si" ? "Almacén activado." : "Almacén desactivado.",
    valores: {},
  };
}
