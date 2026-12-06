import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { columnasTurno, rolesCaja, type Turno } from "../datos";
import { FormularioCierre, FormularioMovimiento } from "../formularios";
import { ArqueoBorrador } from "../arqueo-borrador";
import { ReaperturaPrueba } from "../reapertura";
import { AdelantosTurno } from "../../ventas/adelantos/adelantos-turno";

export default async function DetalleTurno({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ movimiento?: string; cerrado?: string }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !rolesCaja.includes(profile.rol)) notFound();

  const [cabecera, movimientos, filtros] = await Promise.all([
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
  const otro =
    turno.cerrada && profile.rol === "admin"
      ? await client
          .from("resumen_turnos_caja")
          .select("id")
          .eq("operador_id", turno.operador_id)
          .is("cerrada", null)
          .limit(1)
      : null;
  const movimientoConfirmado = movimientos.data?.some(
    (movimiento) => movimiento.id === filtros.movimiento,
  );
  const detalle = [
    { concepto: "Efectivo de apertura", importe: turno.apertura },
    { concepto: "Cobros en efectivo", importe: turno.cobros_efectivo },
    { concepto: "Otros cobros", importe: turno.cobros_otros_medios },
    { concepto: "Ingresos adicionales", importe: turno.ingresos_efectivo },
    { concepto: "Retiros de efectivo", importe: turno.retiros_efectivo },
    { concepto: "Efectivo esperado", importe: turno.efectivo_esperado },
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
        <p>
          {turno.cantidad_cobros} cobros vinculados. El efectivo esperado se
          calcula con la apertura, los cobros en efectivo y los movimientos de
          caja.
        </p>
        {!turno.cerrada && <FormularioCierre turno={turno.id} />}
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
          </div>
        )}
      </section>
      {!turno.cerrada && (
        <ArqueoBorrador esperado={Math.round(turno.efectivo_esperado * 100)} />
      )}
      {turno.cerrada &&
        profile.rol === "admin" &&
        (otro?.error ? (
          <p role="alert" className="erp-notice">
            No se pudo comprobar si hay otro turno abierto.
          </p>
        ) : (
          <ReaperturaPrueba
            cerrada={turno.cerrada}
            otroAbierto={!!otro?.data?.length}
            ahora={new Date().toISOString()}
          />
        ))}
      <section className="erp-panel erp-card" id="movimientos">
        <h2>Movimientos de efectivo</h2>
        {movimientoConfirmado && <p role="status">Movimiento registrado.</p>}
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
      </section>
      <AdelantosTurno client={client} turno={turno.id} />
    </>
  );
}
