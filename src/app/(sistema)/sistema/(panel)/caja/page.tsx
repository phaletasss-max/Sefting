import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { columnasTurno, rolesCaja, type Turno } from "./datos";
import { FormularioApertura } from "./formularios";

const porPagina = 25;

export default async function Caja({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!rolesCaja.includes(profile.rol)) notFound();

  const pagina = z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .catch(1)
    .parse((await searchParams).pagina);
  const desde = (pagina - 1) * porPagina;
  const [propio, turnos] = await Promise.all([
    client
      .from("resumen_turnos_caja")
      .select(columnasTurno)
      .eq("operador_id", profile.id)
      .is("cerrada", null)
      .maybeSingle(),
    client
      .from("resumen_turnos_caja")
      .select(columnasTurno)
      .order("abierta", { ascending: false })
      .order("id")
      .range(desde, desde + porPagina),
  ]);
  const abierto = propio.data as Turno | null;
  const filas = (turnos.data ?? []) as Turno[];

  return (
    <>
      <h1>Caja y arqueo</h1>
      <section className="erp-panel erp-card">
        <h2>Mi turno</h2>
        {propio.error ? (
          <p className="erp-notice" role="alert">
            No se pudo consultar el turno abierto.
          </p>
        ) : abierto ? (
          <>
            <p>
              Abierto el {dateTime.format(new Date(abierto.abierta))}. Efectivo
              esperado {sol.format(abierto.efectivo_esperado)}.
            </p>
            <Link className="btn" href={`/sistema/caja/${abierto.id}`}>
              Abrir detalle del turno
            </Link>
          </>
        ) : (
          <>
            <p>
              Abre un turno para asociarle los cobros que registres desde
              Ventas.
            </p>
            <FormularioApertura intento={randomUUID()} />
          </>
        )}
      </section>
      <section className="erp-panel erp-card">
        <h2>Turnos de caja</h2>
        {turnos.error ? (
          <p className="erp-notice" role="alert">
            No se pudo consultar el historial.
          </p>
        ) : filas.length ? (
          <ul className="space-y-3">
            {filas.slice(0, porPagina).map((turno) => (
              <li key={turno.id}>
                <Link
                  className="underline font-semibold"
                  href={`/sistema/caja/${turno.id}`}
                >
                  {dateTime.format(new Date(turno.abierta))} · {turno.operador}
                </Link>
                <p>
                  {turno.cerrada ? "Cerrado" : "Abierto"} · Esperado{" "}
                  {sol.format(turno.efectivo_esperado)}
                  {turno.diferencia !== null &&
                    ` · Diferencia ${sol.format(turno.diferencia)}`}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin turnos en esta página.</p>
        )}
        {(pagina > 1 || filas.length > porPagina) && (
          <nav
            className="flex flex-wrap items-center gap-3 mt-4"
            aria-label="Páginas de turnos"
          >
            {pagina > 1 && (
              <Link
                className="btn btn-outline"
                href={`/sistema/caja?pagina=${pagina - 1}`}
              >
                Anterior
              </Link>
            )}
            <span>Página {pagina}</span>
            {filas.length > porPagina && (
              <Link
                className="btn btn-outline"
                href={`/sistema/caja?pagina=${pagina + 1}`}
              >
                Siguiente
              </Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
