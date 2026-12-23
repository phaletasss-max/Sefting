import "server-only";
import type { requireAccess } from "@/lib/sistema/auth";
import { periodoActualLima, periodoElegido } from "@/lib/sistema/regimen";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];
export type Parametros = Promise<Record<string, string | string[] | undefined>>;
export type Cuenta = { codigo: string; nombre: string; activa: boolean };

const uno = (v: string | string[] | undefined) =>
  typeof v === "string" ? v : undefined;

/** Periodo y rango de la URL. El rango queda dentro del año de «periodo». */
export async function leerPeriodo(searchParams: Parametros) {
  const p = await searchParams;
  const actual = periodoActualLima();
  const periodo = periodoElegido(uno(p.periodo), actual);
  const pedido = periodoElegido(uno(p.desde), actual);
  const desde =
    uno(p.desde) &&
    pedido <= periodo &&
    pedido.slice(0, 4) === periodo.slice(0, 4)
      ? pedido
      : periodo;
  return {
    actual,
    periodo,
    desde,
    cuenta: uno(p.cuenta),
    repetir: uno(p.repetir),
  };
}

export async function leerCuentas(client: Client): Promise<Cuenta[]> {
  const { data } = await client
    .from("cuentas_contables")
    .select("codigo,nombre,activa")
    .order("codigo")
    .limit(1000);
  // Orden contable: 40111 va dentro de 40, antes que 41.
  return ((data ?? []) as Cuenta[]).sort((a, b) =>
    a.codigo < b.codigo ? -1 : 1,
  );
}
