import { TablaDatos } from "@/components/sistema/tabla-datos";
import { requireAccess } from "@/lib/sistema/auth";
import {
  balanceComprobacion,
  columnasBalance,
  filasBalance,
} from "@/lib/sistema/contabilidad";
import { leerPeriodo, type Parametros } from "../datos";
import {
  EncabezadoContable,
  ErrorContable,
  EstadoPeriodo,
  FormularioPeriodo,
} from "../nav";

export default async function Balance({
  searchParams,
}: {
  searchParams: Parametros;
}) {
  const { client } = await requireAccess(true);
  const { periodo, desde, actual } = await leerPeriodo(searchParams);
  const { data } = await client.rpc("balance_comprobacion_erp", {
    p_desde: desde,
    p_hasta: periodo,
  });
  const b = balanceComprobacion.safeParse(data);
  return (
    <>
      <EncabezadoContable
        seccion="balance"
        titulo="Balance de comprobación"
        descripcion="Saldo inicial, movimiento y saldo final de cada cuenta. Abre una cuenta para ver su mayor."
        periodo={periodo}
      >
        <FormularioPeriodo periodo={periodo} desde={desde} actual={actual} />
      </EncabezadoContable>
      {!b.success ? (
        <ErrorContable />
      ) : (
        <section className="erp-panel erp-card">
          <EstadoPeriodo cerrado={b.data.cerrado} />
          <TablaDatos
            id="balance"
            titulo="Balance de comprobación"
            columnas={columnasBalance}
            filas={filasBalance(
              b.data,
              (cuenta) =>
                `/sistema/contabilidad/mayor?cuenta=${cuenta}&desde=${desde}&periodo=${periodo}`,
            )}
            archivo={`sefting-balance-comprobacion-${desde}-${periodo}`}
          />
        </section>
      )}
    </>
  );
}
