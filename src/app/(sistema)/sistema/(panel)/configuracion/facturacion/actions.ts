"use server";

import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/sistema/auth";
import { modosEmision } from "@/lib/sistema/emision-manual";
import { mensajeBase } from "@/lib/sistema/regimen";
import { leerConfigCpe } from "@/lib/sistema/cpe/config";
import { llamarProveedor, payloadConsulta } from "@/lib/sistema/cpe/pse";
import {
  diagnosticoConexion,
  type ResultadoPrueba,
} from "@/lib/sistema/cpe/prueba-conexion";
import {
  conSeriesConfiguradas,
  leerParametros,
} from "@/lib/sistema/parametros";

export type EstadoPrueba = ResultadoPrueba | null;

/** PT-11.6: consulta de solo lectura al proveedor para comprobar la URL y el token. */
export async function probarConexionSunat(): Promise<EstadoPrueba> {
  const { client } = await requireAccess(true);
  const estado = conSeriesConfiguradas(
    leerConfigCpe(),
    await leerParametros(client),
  );
  if (!estado.listo)
    return {
      ok: false,
      mensaje: "Completa primero las variables que faltan (lista de arriba).",
    };
  if (estado.config.proveedor === "simulado")
    return {
      ok: true,
      mensaje:
        "Modo simulado: no hay proveedor que probar. Los envíos se aceptan sin validez tributaria.",
    };
  const http = await llamarProveedor(
    estado.config,
    payloadConsulta({
      id: "",
      tipo: "boleta",
      serie: estado.config.series.boleta,
      numero: 1,
      fecha_emision: "",
    }),
  );
  return diagnosticoConexion(http.status, http.body);
}

/** PT-14.5: elige entre emisión manual en SUNAT y proveedor autorizado. */
export async function cambiarModoEmision(
  _prev: EstadoPrueba,
  form: FormData,
): Promise<EstadoPrueba> {
  const { client } = await requireAccess(true);
  const modo = String(form.get("modo") ?? "");
  if (!Object.hasOwn(modosEmision, modo))
    return { ok: false, mensaje: "Elige el modo de emisión." };
  const { error } = await client.rpc("cambiar_modo_emision_cpe_erp", {
    p_modo: modo,
  });
  if (error)
    return {
      ok: false,
      mensaje: mensajeBase(error, "No se pudo cambiar el modo de emisión."),
    };
  revalidatePath("/sistema", "layout");
  return {
    ok: true,
    mensaje: `Modo guardado: ${modosEmision[modo as keyof typeof modosEmision]}.`,
  };
}
