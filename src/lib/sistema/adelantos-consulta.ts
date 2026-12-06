import "server-only";
import type { requireAccess } from "./auth";
import { estadosAdelanto } from "./adelantos";
import { aplicarFiltros, filtrosListado } from "./demo-ruc";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];
type Params = Record<string, string | string[] | undefined>;

export const columnasAdelanto =
  "id,codigo,documento,cliente,cliente_id,importe,medio,referencia,registrado,registrado_por_nombre,aplicado,disponible,estado,destino,motivo_liberacion,importe_devuelto,referencia_devolucion,liberado";

export type FilaAdelanto = {
  id: string;
  codigo: string;
  documento: string;
  cliente: string;
  cliente_id: string | null;
  importe: number;
  medio: string;
  referencia: string | null;
  registrado: string;
  registrado_por_nombre: string | null;
  aplicado: number;
  disponible: number;
  estado: keyof typeof estadosAdelanto;
  destino: string | null;
  motivo_liberacion: string | null;
  importe_devuelto: number | null;
  referencia_devolucion: string | null;
  liberado: string | null;
};

/** Filtros del listado: fechas (Lima), estado y búsqueda por código, cliente o documento. */
export function filtrosAdelantos(params: Params) {
  const f = filtrosListado(params);
  const uno = (k: string) => {
    const v = params[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const estado = uno("estado");
  const pagina = Number(uno("pagina") || "1");
  return {
    desde: f.desde,
    hasta: f.hasta,
    vista: f.vista,
    estado: estado in estadosAdelanto ? estado : "",
    buscar: uno("buscar").trim().slice(0, 60),
    pagina:
      Number.isSafeInteger(pagina) && pagina > 0 && pagina <= 1000 ? pagina : 1,
  };
}

export function consultaAdelantos(
  client: Client,
  f: ReturnType<typeof filtrosAdelantos>,
) {
  let q = client
    .from("resumen_adelantos_erp")
    .select(columnasAdelanto, { count: "exact" })
    .order("registrado", { ascending: false })
    .order("id");
  q = aplicarFiltros(q, f, "registrado", false);
  if (f.estado) q = q.eq("estado", f.estado);
  if (f.buscar) {
    const t = f.buscar.replace(/[%,()*\\]/g, " ");
    q = q.or(`codigo.ilike.%${t}%,cliente.ilike.%${t}%,documento.ilike.%${t}%`);
  }
  return q;
}
