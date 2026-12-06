import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { columnasTurno, rolesCaja, type Turno } from "../datos";
import { FormularioCierre, FormularioMovimiento } from "../formularios";
import { AdelantosTurno } from "../../ventas/adelantos/adelantos-turno";
import { FormularioReapertura } from "../reapertura";
import { FormularioDeposito } from "../bancos/formularios";
import { Desplegable } from "@/components/sistema/desplegable";

type Cierre = {
  id: string;
  origen: string;
  cerrado: string;
  efectivo_esperado: number;
  efectivo_contado: number;
  diferencia: number;
  explicacion: string | null;
  reabierto: string | null;
  motivo_reapertura: string | null;
  caja_cierre_denominaciones: {
    denominacion: number;
    cantidad: number;
    importe: number;
  }[];
};

export default async function DetalleTurno({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    movimiento?: string;
    cerrado?: string;
    reabierto?: string;
    deposito?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !rolesCaja.includes(profile.rol)) notFound();

  const [cabecera, movimientos, filtros, cierres] = await Promise.all([
    client
      .from("resumen_turnos_caja")
      .select(columnasTurno)
      .eq("id", id.data)
      .maybeSingle(),
    client
      .from("caja_movimientos")
      .select("id,tipo,importe,concepto,registrado")
      .eq("turno_id", id.data)
      .order("registrado", { ascending: false })
      .order("id")
      .limit(50),
    searchParams,
    client
      .from("caja_cierres")
      .select(
        "id,origen,cerrado,efectivo_esperado,efectivo_contado,diferencia,explicacion,reabierto,motivo_reapertura,caja_cierre_denominaciones(denominacion,cantidad,importe)",
      )
      .eq("turno_id", id.data)
      .order("cerrado", { ascending: false }),
  ]);
  if (!cabecera.data) {
    if (cabecera.error)
      return (
        <p role="alert" className="erp-notice">
          No se pudo consultar el turno.{" "}
          <Link className="underline" href="/sistema/caja">
            Volver a caja
          </Link>
        </p>
      );
    notFound();
  }
  const turno = cabecera.data as Turno;
  const diaLima = (fecha: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(
      fecha,
    );
  // La base vuelve a comprobar el día, el rol y que no haya otro turno abierto.
  const reabrible =
    profile.rol === "admin" &&
    !!turno.cerrada &&
    diaLima(new Date(turno.cerrada)) === diaLima(new Date());
  const listaCierres = (cierres.data ?? []) as Cierre[];
  const vigente = listaCierres.find((c) => !c.reabierto);
  const conteo = (vigente?.caja_cierre_denominaciones ?? [])
    .filter((d) => d.cantidad > 0)
    .sort((a, b) => b.denominacion - a.denominacion);
  const propio = !turno.cerrada && turno.operador_id === profile.id;
  // Cuentas activas para depositar el efectivo del turno (PT-10.3).
  const cuentas = propio
    ? await client
        .from("cuentas_bancarias")
        .select("id,nombre,banco")
        .eq("activa", true)
        .order("nombre")
    : null;
  const movimientoConfirmado = movimientos.data?.some(
    (movimiento) => movimiento.id === filtros.movimiento,
  );
  const detalle = [
    { concepto: "Efectivo de apertura", importe: turno.apertura },
    { concepto: "Cobros en efectivo", importe: turno.cobros_efectivo },
    { concepto: "Ingresos adicionales", importe: turno.ingresos_efectivo },
    { concepto: "Retiros de efectivo", importe: turno.retiros_efectivo },
    { concepto: "Efectivo esperado", importe: turno.efectivo_esperado },
  ];
  // Cobros que no entran a la caja física, cada medio por separado (PT-10.4).
  const otrosMedios = [
    { concepto: "Tarjeta", importe: turno.cobros_tarjeta },
    { concepto: "Transferencia", importe: turno.cobros_transferencia },
    { concepto: "Yape", importe: turno.cobros_yape },
    { concepto: "Plin", importe: turno.cobros_plin },
    ...(turno.cobros_billetera
      ? [
          {
            concepto: "Billetera digital (anterior)",
            importe: turno.cobros_billetera,
          },
        ]
      : []),
    { concepto: "Total otros medios", importe: turno.cobros_otros_medios },
  ];

  return (
    <>
      <Link className="underline" href="/sistema/caja">
        Volver a caja
      </Link>
      <h1>Turno de {turno.operador}</h1>
      <p>
        Abierto el {dateTime.format(new Date(turno.abierta))}
        {turno.cerrada &&
          ` · Cerrado el ${dateTime.format(new Date(turno.cerrada))}`}
      </p>
      <section className="erp-panel erp-card" id="arqueo">
        <h2>Arqueo</h2>
        {turno.cerrada && filtros.cerrado === "1" && (
          <p role="status">Turno cerrado.</p>
        )}
        {!turno.cerrada && filtros.reabierto === "1" && (
          <p role="status">Turno reabierto. Queda registrado el motivo.</p>
        )}
        <dl className="erp-fields">
          {detalle.map(({ concepto, importe }) => (
            <div key={concepto}>
              <dt>{concepto}</dt>
              <dd className="text-lg font-semibold">{sol.format(importe)}</dd>
            </div>
          ))}
          {turno.efectivo_contado !== null && turno.diferencia !== null && (
            <>
              <div>
                <dt>Efectivo contado</dt>
                <dd className="text-lg font-semibold">
                  {sol.format(turno.efectivo_contado)}
                </dd>
              </div>
              <div>
                <dt>
                  {turno.diferencia < 0
                    ? "Faltante"
                    : turno.diferencia > 0
                      ? "Sobrante"
                      : "Diferencia"}
                </dt>
                <dd className="text-lg font-semibold">
                  {sol.format(Math.abs(turno.diferencia))}
                </dd>
              </div>
            </>
          )}
        </dl>
        <h3>Cobros por otros medios (no se cuentan en la caja)</h3>
        <dl className="erp-fields">
          {otrosMedios.map(({ concepto, importe }) => (
            <div key={concepto}>
              <dt>{concepto}</dt>
              <dd className="font-semibold">{sol.format(importe)}</dd>
            </div>
          ))}
        </dl>
        <p>
          {turno.cantidad_cobros} cobros vinculados. El efectivo esperado se
          calcula con la apertura, los cobros en efectivo y los movimientos de
          caja.
        </p>
        {vigente?.explicacion && (
          <p>
            <strong>Explicación de la diferencia:</strong> {vigente.explicacion}
          </p>
        )}
        {conteo.length > 0 && (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <caption>Conteo por denominación</caption>
              <thead>
                <tr>
                  <th>Billete o moneda</th>
                  <th>Cantidad</th>
                  <th>Importe</th>
                </tr>
              </thead>
              <tbody>
                {conteo.map((d) => (
                  <tr key={d.denominacion}>
                    <td>{sol.format(d.denominacion)}</td>
                    <td>{d.cantidad}</td>
                    <td>{sol.format(d.importe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {cierres.error && (
          <p role="alert" className="erp-notice">
            No se pudo consultar el detalle del arqueo.
          </p>
        )}
        {!turno.cerrada && (
          <>
            <h3>Cerrar turno con arqueo</h3>
            <p>
              Cuenta los billetes y monedas de la caja. Si lo contado no
              coincide con lo esperado, explica la diferencia.
            </p>
            <FormularioCierre
              turno={turno.id}
              intento={randomUUID()}
              esperado={Math.round(turno.efectivo_esperado * 100)}
            />
          </>
        )}
        {turno.cerrada && (
          <div className="flex flex-wrap gap-3">
            <a
              className="btn btn-outline"
              href={"/sistema/documento/arqueo/" + turno.id}
              target="_blank"
              rel="noopener"
            >
              Ver / imprimir cierre
            </a>
            <a
              className="btn btn-outline"
              href={"/sistema/documento/arqueo/" + turno.id + "?descargar=1"}
            >
              Descargar PDF
            </a>
            {reabrible && (
              <Desplegable etiqueta="Reabrir turno" panel>
                <FormularioReapertura turno={turno.id} />
              </Desplegable>
            )}
          </div>
        )}
      </section>
      {listaCierres.some((c) => c.reabierto) && (
        <section className="erp-panel erp-card">
          <h2>Historial de cierres y reaperturas</h2>
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Cierre</th>
                  <th>Esperado</th>
                  <th>Contado</th>
                  <th>Diferencia</th>
                  <th>Reapertura</th>
                </tr>
              </thead>
              <tbody>
                {listaCierres.map((c) => (
                  <tr key={c.id}>
                    <td>{dateTime.format(new Date(c.cerrado))}</td>
                    <td>{sol.format(c.efectivo_esperado)}</td>
                    <td>{sol.format(c.efectivo_contado)}</td>
                    <td>
                      {sol.format(c.diferencia)}
                      {c.explicacion && ` · ${c.explicacion}`}
                    </td>
                    <td>
                      {c.reabierto
                        ? `${dateTime.format(new Date(c.reabierto))} · ${c.motivo_reapertura}`
                        : "Vigente"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="erp-panel erp-card" id="movimientos">
        <h2>Movimientos de efectivo</h2>
        {movimientoConfirmado && <p role="status">Movimiento registrado.</p>}
        {filtros.deposito === "1" && (
          <p role="status">
            Depósito registrado: salió de la caja y entró a la cuenta.
          </p>
        )}
        {movimientos.error ? (
          <p className="erp-notice" role="alert">
            No se pudo cargar el historial de movimientos.
          </p>
        ) : movimientos.data?.length ? (
          <ul className="space-y-3">
            {movimientos.data.map((movimiento) => (
              <li key={movimiento.id}>
                <strong>
                  {movimiento.tipo === "ingreso" ? "+" : "−"}
                  {sol.format(movimiento.importe)} · {movimiento.concepto}
                </strong>
                <p>{dateTime.format(new Date(movimiento.registrado))}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin movimientos registrados.</p>
        )}
        {turno.cantidad_movimientos > 50 && (
          <p>Últimos 50 de {turno.cantidad_movimientos} movimientos.</p>
        )}
        {!turno.cerrada &&
          turno.operador_id === profile.id &&
          !movimientos.error && (
            <FormularioMovimiento
              key={filtros.movimiento}
              turno={turno.id}
              intento={randomUUID()}
            />
          )}
        {propio && !!cuentas?.data?.length && (
          <Desplegable etiqueta="Depositar efectivo en el banco" panel>
            <FormularioDeposito
              intento={randomUUID()}
              turno={turno.id}
              cuentas={cuentas.data}
            />
          </Desplegable>
        )}
      </section>
      <AdelantosTurno client={client} turno={turno.id} />
    </>
  );
}
