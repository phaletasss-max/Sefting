import type { Metadata } from "next";
import {
  leerDocumentosCliente,
  leerOrdenCliente,
} from "@/lib/sistema/enlace-cliente-servidor";
import {
  estadosCotizacionPublica,
  estadosOrdenPublica,
  type OrdenPublica,
} from "@/lib/sistema/enlace-cliente";
import { etiquetaMomento, etiquetaVista } from "@/lib/sistema/evidencias";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Estado de su vehículo",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  openGraph: null,
};

const fecha = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Lima",
});

const sol = new Intl.NumberFormat("es-PE", {
  style: "currency",
  currency: "PEN",
});
const dia = (iso: string) => iso.split("-").reverse().join("/");

function hito(h: OrdenPublica["linea"][number]) {
  if (h.tipo === "apertura") return "Vehículo recibido en el taller";
  if (h.tipo === "acta")
    return h.acta === "ingreso"
      ? "Acta de ingreso registrada"
      : "Acta de salida registrada";
  return h.estado ? estadosOrdenPublica[h.estado] : "Actualización";
}

export default async function OrdenCliente({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const o = await leerOrdenCliente(token);
  const docs = o ? await leerDocumentosCliente(token) : null;
  return (
    <main className="mx-auto max-w-2xl space-y-5 p-5">
      <h1 className="text-2xl font-bold">Sefting · Estado de su vehículo</h1>
      {!o ? (
        <p role="status">
          El enlace no está disponible. Solicite uno nuevo al taller.
        </p>
      ) : (
        <>
          <section className="space-y-1 rounded border p-4">
            <p className="text-sm">
              {o.vehiculo} · Placa <strong>{o.placa}</strong> · Orden {o.codigo}
            </p>
            <p className="text-xl font-semibold">
              {estadosOrdenPublica[o.estado]}
            </p>
            <p className="text-sm">
              Desde {fecha.format(new Date(o.estado_desde))}
            </p>
            {o.fecha_prometida && !o.salida && (
              <p>
                Fecha estimada de entrega:{" "}
                {fecha.format(new Date(o.fecha_prometida))}
              </p>
            )}
            {o.salida && <p>Entregado el {fecha.format(new Date(o.salida))}</p>}
          </section>
          {o.tareas_total > 0 && (
            <section className="space-y-2">
              <h2 className="font-semibold">Avance del trabajo</h2>
              <progress
                className="w-full"
                max={o.tareas_total}
                value={o.tareas_terminadas}
                aria-label="Tareas terminadas"
              />
              <p className="text-sm">
                {o.tareas_terminadas} de {o.tareas_total} tareas terminadas
              </p>
            </section>
          )}
          <section className="space-y-2">
            <h2 className="font-semibold">Historial</h2>
            <ol className="space-y-2 border-l pl-4">
              {o.linea.map((h, i) => (
                <li key={i}>
                  <strong>{hito(h)}</strong>
                  <p className="text-sm">{fecha.format(new Date(h.fecha))}</p>
                </li>
              ))}
            </ol>
          </section>
          {docs && docs.fotos.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-semibold">Fotos de su vehículo</h2>
              <div className="grid grid-cols-2 gap-3">
                {docs.fotos.map((f, i) => (
                  <figure key={i} className="space-y-1">
                    {/* eslint-disable-next-line @next/next/no-img-element -- imagen reducida en la página, sin URL de Storage */}
                    <img
                      src={f.src}
                      alt={`${etiquetaVista[f.tipo]} (${etiquetaMomento[f.momento].toLowerCase()})`}
                      className="w-full rounded border"
                      loading="lazy"
                    />
                    <figcaption className="text-xs">
                      {etiquetaVista[f.tipo]} ·{" "}
                      {etiquetaMomento[f.momento].toLowerCase()} ·{" "}
                      {fecha.format(new Date(f.registrada))}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}
          {docs && (docs.cotizaciones.length > 0 || docs.actas.length > 0) && (
            <section className="space-y-2">
              <h2 className="font-semibold">Documentos</h2>
              <ul className="space-y-2">
                {docs.cotizaciones.map((c) => (
                  <li key={c.codigo} className="rounded border p-3 text-sm">
                    <strong>
                      Cotización {c.codigo}
                      {c.version > 1 && ` · versión ${c.version}`}
                    </strong>
                    <p>
                      {estadosCotizacionPublica[c.estado]} · Total{" "}
                      {sol.format(c.total)}
                      {c.estado === "enviada" &&
                        ` · válida hasta el ${dia(c.vence)}`}
                    </p>
                  </li>
                ))}
                {docs.actas.map((tipo) => (
                  <li key={tipo}>
                    <a
                      className="underline"
                      href={`/o/${token}/acta/${tipo}`}
                      rel="noreferrer"
                    >
                      {tipo === "salida"
                        ? "Descargar acta de salida y garantía (PDF)"
                        : "Descargar acta de ingreso (PDF)"}
                    </a>
                  </li>
                ))}
              </ul>
              {docs.cotizaciones.some((c) => c.estado === "enviada") && (
                <p className="text-sm">
                  Para aprobar una cotización use el enlace de aprobación que le
                  envió el taller.
                </p>
              )}
            </section>
          )}
          <p className="text-sm">
            Ingreso: {fecha.format(new Date(o.ingreso))}. Para consultas,
            comuníquese con el taller.
          </p>
        </>
      )}
    </main>
  );
}
