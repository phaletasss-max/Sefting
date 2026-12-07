import type { Metadata } from "next";
import { leerOrdenCliente } from "@/lib/sistema/enlace-cliente-servidor";
import {
  estadosOrdenPublica,
  type OrdenPublica,
} from "@/lib/sistema/enlace-cliente";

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
          <p className="text-sm">
            Ingreso: {fecha.format(new Date(o.ingreso))}. Para consultas,
            comuníquese con el taller.
          </p>
        </>
      )}
    </main>
  );
}
