import { TablaDatos } from "@/components/sistema/tabla-datos";
import { requireAccess } from "@/lib/sistema/auth";
import {
  columnasDiario,
  filasDiario,
  libroDiario,
} from "@/lib/sistema/contabilidad";
import { leerPeriodo, type Parametros } from "../datos";
import {
  EncabezadoContable,
  ErrorContable,
  EstadoPeriodo,
  FormularioPeriodo,
} from "../nav";

export default async function Diario({
  searchParams,
}: {
  searchParams: Parametros;
}) {
  const { client } = await requireAccess(true);
  const { periodo, desde, actual } = await leerPeriodo(searchParams);
  const { data } = await client.rpc("libro_diario_erp", {
    p_desde: desde,
    p_hasta: periodo,
  });
  const d = libroDiario.safeParse(data);
  return (
    <>
      <EncabezadoContable
        seccion="diario"
        titulo="Libro diario"
        descripcion="Todos los asientos en orden de fecha, con la operación que los originó."
        periodo={periodo}
      >
        <FormularioPeriodo periodo={periodo} desde={desde} actual={actual} />
      </EncabezadoContable>
      {!d.success ? (
        <ErrorContable />
      ) : (
        <section className="erp-panel erp-card">
          <p className="erp-barra">
            <EstadoPeriodo cerrado={d.data.cerrado} />
            <span className="erp-muted text-sm">
              {d.data.asientos} asientos
            </span>
          </p>
          <TablaDatos
            id="diario"
            titulo="Libro diario"
            columnas={columnasDiario}
            filas={filasDiario(d.data)}
            archivo={`sefting-diario-${desde}-${periodo}`}
          />
        </section>
      )}
    </>
  );
}
