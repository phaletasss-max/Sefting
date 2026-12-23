import { requireAccess } from "@/lib/sistema/auth";
import {
  clasificacionContable,
  type MovimientoClasificable,
} from "@/lib/sistema/contabilidad";
import { sol } from "@/lib/sistema/taller";
import {
  leerCuentas,
  leerPeriodo,
  type Cuenta,
  type Parametros,
} from "../datos";
import { FormularioClasificar } from "../formularios";
import { EncabezadoContable, ErrorContable, FormularioPeriodo } from "../nav";

const maximoEnPantalla = 100;

function Grupo({
  titulo,
  filas,
  cuentas,
  cerrado,
}: {
  titulo: string;
  filas: MovimientoClasificable[];
  cuentas: Cuenta[];
  cerrado: boolean;
}) {
  if (filas.length === 0) return null;
  const activas = cuentas.filter((c) => c.activa);
  const nombre = (codigo: string) =>
    cuentas.find((c) => c.codigo === codigo)?.nombre ?? "";
  return (
    <section className="erp-panel erp-card mb-5">
      <h2>
        {titulo} ({filas.length})
      </h2>
      <ul className="erp-filas">
        {filas.slice(0, maximoEnPantalla).map((m) => (
          <li key={`${m.origen}-${m.id}`} className="py-3">
            <div>
              <strong>{m.concepto}</strong> · {sol.format(m.importe)}
              <p className="erp-muted text-sm">
                {m.fecha.split("-").reverse().join("/")} · {m.documento} ·{" "}
                {m.naturaleza === "egreso" ? "Egreso" : "Ingreso"}
                {m.fuente !== "pendiente" &&
                  ` · ${m.cuenta} ${nombre(m.cuenta)}${m.fuente === "regla" ? " (por regla)" : ""}`}
              </p>
            </div>
            {!cerrado && (
              <FormularioClasificar movimiento={m} cuentas={activas} />
            )}
          </li>
        ))}
      </ul>
      {filas.length > maximoEnPantalla && (
        <p className="erp-muted text-sm">
          Se muestran {maximoEnPantalla} de {filas.length}. El resto está en el
          Libro diario.
        </p>
      )}
    </section>
  );
}

export default async function Clasificar({
  searchParams,
}: {
  searchParams: Parametros;
}) {
  const { client } = await requireAccess(true);
  const { periodo, actual } = await leerPeriodo(searchParams);
  const [{ data }, cuentas] = await Promise.all([
    client.rpc("clasificacion_contable_erp", { p_periodo: periodo }),
    leerCuentas(client),
  ]);
  const c = clasificacionContable.safeParse(data);
  return (
    <>
      <EncabezadoContable
        seccion="clasificar"
        titulo="Clasificar gastos e ingresos"
        descripcion="Movimientos de caja, bancos y cuentas por pagar que no vienen de una venta ni de una compra."
        periodo={periodo}
      >
        <FormularioPeriodo periodo={periodo} actual={actual} />
      </EncabezadoContable>
      {!c.success ? (
        <ErrorContable />
      ) : (
        <>
          {c.data.cerrado && (
            <p className="erp-notice" role="status">
              El mes está cerrado: la clasificación es solo de consulta.
            </p>
          )}
          <Grupo
            titulo="Pendientes"
            filas={c.data.filas.filter((f) => f.fuente === "pendiente")}
            cuentas={cuentas}
            cerrado={c.data.cerrado}
          />
          <Grupo
            titulo="Clasificados"
            filas={c.data.filas.filter((f) => f.fuente !== "pendiente")}
            cuentas={cuentas}
            cerrado={c.data.cerrado}
          />
          {c.data.filas.length === 0 && (
            <p>No hay movimientos por clasificar en este mes.</p>
          )}
        </>
      )}
    </>
  );
}
