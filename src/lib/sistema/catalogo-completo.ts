import type { SupabaseClient } from "@supabase/supabase-js";
import { loteCatalogo, type FilaCatalogo } from "./catalogo-exportacion.ts";

const limite = 100;
export const maximoCatalogo = 2000;

/** Lee el catálogo completo por lotes, o el motivo por el que no se pudo leer entero. */
export async function leerCatalogo(
  client: Pick<SupabaseClient, "rpc">,
  tipo: "almacenable" | "servicio",
  q: string,
): Promise<
  { filas: FilaCatalogo[] } | { error: "consulta" | "cambio" | "maximo" }
> {
  const filas: FilaCatalogo[] = [];
  const ids = new Set<string>();
  let total: number | null = null;
  do {
    const r = await client.rpc("listar_productos_erp", {
      p_tipo: tipo,
      p_termino: q,
      p_limite: limite,
      p_desde: filas.length,
    });
    if (r.error) return { error: "consulta" };
    const lote = loteCatalogo(r.data, tipo, total, ids, limite);
    if (!lote) return { error: "cambio" };
    total = lote.total;
    if (total > maximoCatalogo) return { error: "maximo" };
    if (!lote.filas.length && filas.length < total) return { error: "cambio" };
    for (const f of lote.filas) {
      ids.add(f.id);
      filas.push(f);
    }
  } while (filas.length < total);
  return { filas };
}

export const avisosCatalogo = {
  consulta: "No se pudo consultar el catálogo.",
  cambio: "El catálogo cambió durante la consulta. Vuelve a intentar.",
  maximo: `Hay más de ${maximoCatalogo} artículos. Escribe un filtro para verlos sin omitir ninguno.`,
} as const;
