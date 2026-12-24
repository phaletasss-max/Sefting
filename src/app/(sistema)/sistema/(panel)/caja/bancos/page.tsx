import { AvisoCorte } from "@/components/sistema/aviso-corte";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { Desplegable, FilaEditable } from "@/components/sistema/desplegable";
import { marcarConciliado } from "./actions";
import {
  FormularioAnular,
  FormularioConciliacion,
  FormularioCuenta,
  FormularioMovimientoBanco,
  FormularioVincular,
  type CuentaEditable,
} from "./formularios";

type Cuenta = CuentaEditable & {
  ingresos: number;
  egresos: number;
  saldo: number;
  cantidad_movimientos: number;
  sin_conciliar: number;
};
type Movimiento = {
  id: string;
  fecha: string;
  tipo: string;
  naturaleza: "ingreso" | "egreso";
  importe: number;
  concepto: string;
  operacion: string | null;
  conciliado: boolean;
  anulado: string | null;
  motivo_anulacion: string | null;
};
type Pendiente = {
  origen: string;
  id: string;
  fecha: string;
  naturaleza: string;
  importe: number;
  medio: string;
  referencia: string | null;
  concepto: string;
};
type Conciliacion = {
  id: string;
  mes: string;
  saldo_extracto: number;
  saldo_sistema: number;
  diferencia: number;
  observacion: string | null;
  registrada: string;
  reemplazada: string | null;
};

const tipos: Record<string, string> = {
  deposito_caja: "Depósito desde caja",
  cobro: "Cobro de venta",
  devolucion_cobro: "Devolución de cobro",
  pago_proveedor: "Pago a proveedor",
  ingreso: "Ingreso manual",
  egreso: "Egreso manual",
};
const medios: Record<string, string> = {
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  yape: "Yape",
  plin: "Plin",
  billetera: "Billetera (anterior)",
};

export default async function Bancos({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client } = await requireAccess(true);
  const q = await searchParams;
  const hoy = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());
  const mesParam = typeof q.mes === "string" ? q.mes : "";
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(mesParam)
    ? mesParam
    : hoy.slice(0, 7);
  const [anio, numMes] = mes.split("-").map(Number);
  const finMes = new Date(Date.UTC(anio, numMes, 0)).toISOString().slice(0, 10);

  const [cuentasR, pendientesR] = await Promise.all([
    client
      .from("resumen_cuentas_bancarias")
      .select(
        "id,banco,nombre,numero,cci,saldo_inicial,fecha_saldo_inicial,medios_cobro,activa,motivo_desactivacion,ingresos,egresos,saldo,cantidad_movimientos,sin_conciliar",
      )
      .order("activa", { ascending: false })
      .order("nombre"),
    client
      .from("operaciones_banco_pendientes")
      .select("origen,id,fecha,naturaleza,importe,medio,referencia,concepto", {
        count: "exact",
      })
      .order("fecha", { ascending: false })
      .limit(50),
  ]);
  const cuentas = (cuentasR.data ?? []) as Cuenta[];
  const activas = cuentas.filter((c) => c.activa);
  const elegidaId = z.uuid().safeParse(q.cuenta);
  const elegida =
    cuentas.find((c) => elegidaId.success && c.id === elegidaId.data) ??
    cuentas[0];
  const volver = elegida
    ? `/sistema/caja/bancos?cuenta=${elegida.id}&mes=${mes}`
    : "/sistema/caja/bancos";

  const [movimientosR, conciliacionesR] = elegida
    ? await Promise.all([
        client
          .from("movimientos_bancarios")
          .select(
            "id,fecha,tipo,naturaleza,importe,concepto,operacion,conciliado,anulado,motivo_anulacion",
            { count: "exact" },
          )
          .eq("cuenta_id", elegida.id)
          .gte("fecha", mes + "-01")
          .lte("fecha", finMes)
          .order("fecha", { ascending: false })
          .order("registrado", { ascending: false })
          .limit(1000),
        client
          .from("conciliaciones_bancarias")
          .select(
            "id,mes,saldo_extracto,saldo_sistema,diferencia,observacion,registrada,reemplazada",
          )
          .eq("cuenta_id", elegida.id)
          .order("mes", { ascending: false })
          .order("registrada", { ascending: false })
          .limit(24),
      ])
    : [null, null];
  const movimientos = (movimientosR?.data ?? []) as Movimiento[];
  const conciliaciones = (conciliacionesR?.data ?? []) as Conciliacion[];
  const vigentes = movimientos.filter((m) => !m.anulado);
  const ingresosMes = vigentes
    .filter((m) => m.naturaleza === "ingreso")
    .reduce((a, m) => a + m.importe, 0);
  const egresosMes = vigentes
    .filter((m) => m.naturaleza === "egreso")
    .reduce((a, m) => a + m.importe, 0);
  const pendientes = (pendientesR.data ?? []) as Pendiente[];

  return (
    <>
      <p className="erp-label">FINANZAS</p>
      <h1>Cuentas bancarias y conciliación</h1>
      <Link href="/sistema/caja" className="underline">
        Volver a caja
      </Link>
      {q.guardada === "1" && <p role="status">Cuenta guardada.</p>}
      <section className="erp-panel erp-card">
        <h2>Cuentas</h2>
        {cuentasR.error ? (
          <p role="alert" className="erp-notice">
            No se pudieron consultar las cuentas.
          </p>
        ) : cuentas.length ? (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Cuenta</th>
                  <th>Número</th>
                  <th>Cobros que recibe</th>
                  <th>Saldo</th>
                  <th>Sin conciliar</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {cuentas.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link
                        className="underline"
                        href={`/sistema/caja/bancos?cuenta=${c.id}&mes=${mes}`}
                      >
                        {c.banco} · {c.nombre}
                      </Link>
                    </td>
                    <td>{c.numero}</td>
                    <td>
                      {c.medios_cobro.map((m) => medios[m] ?? m).join(", ") ||
                        "—"}
                    </td>
                    <td>{sol.format(c.saldo)}</td>
                    <td>{c.sin_conciliar}</td>
                    <td>{c.activa ? "Activa" : "Desactivada"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>
            Aún no hay cuentas. Registra las cuentas de la empresa con su saldo
            inicial para empezar.
          </p>
        )}
        <Desplegable etiqueta="Nueva cuenta" panel>
          <FormularioCuenta intento={randomUUID()} hoy={hoy} />
        </Desplegable>
      </section>

      {elegida && (
        <section className="erp-panel erp-card" id="movimientos">
          <h2>
            {elegida.banco} · {elegida.nombre}
          </h2>
          <p>
            Saldo actual <strong>{sol.format(elegida.saldo)}</strong> · saldo
            inicial {sol.format(elegida.saldo_inicial)} al{" "}
            {elegida.fecha_saldo_inicial}
            {!elegida.activa &&
              ` · Desactivada: ${elegida.motivo_desactivacion}`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Desplegable etiqueta="Editar cuenta" panel>
              <FormularioCuenta
                intento={elegida.id}
                cuenta={elegida}
                hoy={hoy}
              />
            </Desplegable>
            {elegida.activa && (
              <Desplegable etiqueta="Ingreso o egreso manual" panel>
                <FormularioMovimientoBanco
                  intento={randomUUID()}
                  cuenta={elegida.id}
                  hoy={hoy}
                />
              </Desplegable>
            )}
          </div>
          <form
            method="get"
            className="erp-form flex flex-wrap items-end gap-2"
          >
            <input type="hidden" name="cuenta" value={elegida.id} />
            <label>
              Mes
              <input
                name="mes"
                type="month"
                defaultValue={mes}
                max={hoy.slice(0, 7)}
              />
            </label>
            <button className="btn btn-outline">Ver mes</button>
          </form>
          <p>
            {mes}: ingresos {sol.format(ingresosMes)} · egresos{" "}
            {sol.format(egresosMes)} · {vigentes.length} movimientos vigentes
          </p>
          <AvisoCorte
            total={movimientosR?.count}
            mostrados={movimientos.length}
            detalle="Los importes del mes suman solo los que se muestran; el saldo de la cuenta sí está completo."
          />
          {movimientosR?.error ? (
            <p role="alert" className="erp-notice">
              No se pudieron consultar los movimientos.
            </p>
          ) : movimientos.length ? (
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Tipo</th>
                    <th>Concepto</th>
                    <th>Operación</th>
                    <th>Ingreso</th>
                    <th>Egreso</th>
                    <th>Conciliado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {movimientos.map((m) => (
                    <tr key={m.id} className={m.anulado ? "opacity-60" : ""}>
                      <td>{m.fecha}</td>
                      <td>{tipos[m.tipo] ?? m.tipo}</td>
                      <td>
                        {m.concepto}
                        {m.anulado && ` · Anulado: ${m.motivo_anulacion}`}
                      </td>
                      <td>{m.operacion ?? "—"}</td>
                      <td>
                        {m.naturaleza === "ingreso"
                          ? sol.format(m.importe)
                          : ""}
                      </td>
                      <td>
                        {m.naturaleza === "egreso" ? sol.format(m.importe) : ""}
                      </td>
                      <td>
                        {m.anulado ? (
                          "—"
                        ) : (
                          <form action={marcarConciliado}>
                            <input type="hidden" name="id" value={m.id} />
                            <input type="hidden" name="volver" value={volver} />
                            <input
                              type="hidden"
                              name="conciliado"
                              value={m.conciliado ? "no" : "si"}
                            />
                            <button
                              className="underline"
                              aria-label={
                                m.conciliado
                                  ? "Quitar marca de conciliado"
                                  : "Marcar como conciliado"
                              }
                            >
                              {m.conciliado ? "Sí" : "No"}
                            </button>
                          </form>
                        )}
                      </td>
                      <td>
                        {!m.anulado &&
                          !m.conciliado &&
                          m.tipo !== "deposito_caja" && (
                            <Desplegable etiqueta="Anular">
                              <FormularioAnular
                                movimiento={m.id}
                                volver={volver}
                              />
                            </Desplegable>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Sin movimientos en este mes.</p>
          )}
        </section>
      )}

      {elegida && (
        <section className="erp-panel erp-card" id="conciliacion">
          <h2>Conciliación mensual</h2>
          <p>
            Escribe el saldo del extracto del banco al cierre del mes. El
            sistema lo compara con su saldo a esa fecha; si difieren, explica la
            diferencia.
          </p>
          <Desplegable etiqueta="Registrar conciliación" panel>
            <FormularioConciliacion
              intento={randomUUID()}
              cuenta={elegida.id}
              mes={mes}
            />
          </Desplegable>
          {conciliaciones.length ? (
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Mes</th>
                    <th>Extracto</th>
                    <th>Sistema</th>
                    <th>Diferencia</th>
                    <th>Observación</th>
                    <th>Registrada</th>
                  </tr>
                </thead>
                <tbody>
                  {conciliaciones.map((c) => (
                    <tr
                      key={c.id}
                      className={c.reemplazada ? "opacity-60" : ""}
                    >
                      <td>{c.mes.slice(0, 7)}</td>
                      <td>{sol.format(c.saldo_extracto)}</td>
                      <td>{sol.format(c.saldo_sistema)}</td>
                      <td>{sol.format(c.diferencia)}</td>
                      <td>{c.observacion ?? "—"}</td>
                      <td>
                        {dateTime.format(new Date(c.registrada))}
                        {c.reemplazada && " · reemplazada"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Sin conciliaciones registradas.</p>
          )}
        </section>
      )}

      <section className="erp-panel erp-card" id="pendientes">
        <h2>Cobros y pagos sin cuenta</h2>
        <p>
          Cobros y pagos que no fueron en efectivo y todavía no están en una
          cuenta. Los cobros por un medio con cuenta asignada entran solos.
        </p>
        <AvisoCorte
          total={pendientesR.count}
          mostrados={pendientes.length}
          detalle="Al llevarlos a una cuenta aparecen los siguientes."
        />
        {pendientesR.error ? (
          <p role="alert" className="erp-notice">
            No se pudieron consultar las operaciones pendientes.
          </p>
        ) : pendientes.length ? (
          <ul className="space-y-3">
            {pendientes.map((p) => (
              <li key={p.origen + p.id}>
                <FilaEditable
                  etiqueta="Llevar a cuenta"
                  datos={
                    <>
                      {p.fecha} · {p.concepto} · {medios[p.medio] ?? p.medio}
                      {p.referencia && ` · ${p.referencia}`} ·{" "}
                      {p.naturaleza === "ingreso" ? "+" : "−"}
                      {sol.format(p.importe)}
                    </>
                  }
                >
                  {activas.length ? (
                    <FormularioVincular
                      intento={randomUUID()}
                      origen={p.origen}
                      operacion={p.id}
                      cuentas={activas}
                    />
                  ) : (
                    <p>Primero registra una cuenta activa.</p>
                  )}
                </FilaEditable>
              </li>
            ))}
          </ul>
        ) : (
          <p>No hay operaciones pendientes.</p>
        )}
      </section>
    </>
  );
}
