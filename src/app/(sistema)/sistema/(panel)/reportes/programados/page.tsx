import { randomUUID } from "node:crypto";
import Link from "next/link";
import { TablaDatos } from "@/components/sistema/tabla-datos";
import { requireAccess } from "@/lib/sistema/auth";
import { configCorreo } from "@/lib/sistema/correo-cotizacion";
import {
  estadosEnvio,
  frecuencias,
  nombrePeriodoEnvio,
  reportesProgramables,
  type Frecuencia,
  type ReporteProgramable,
} from "@/lib/sistema/reportes-programados";
import { dateTime } from "@/lib/sistema/taller";
import { CambiarReporte, EnviarAhora, ProgramarReporte } from "./formularios";

type Programa = {
  id: string;
  reporte: ReporteProgramable;
  frecuencia: Frecuencia;
  destinatario: string;
  activo: boolean;
};
type Envio = {
  id: string;
  programa_id: string;
  periodo: string;
  estado: string;
  intentos: number;
  detalle: string | null;
  registrado: string;
};
const opciones = Object.entries(reportesProgramables).flatMap(([id, r]) =>
  r.frecuencias.map((f) => ({
    valor: `${id}:${f}`,
    texto: `${r.titulo} · ${frecuencias[f].toLowerCase()}`,
  })),
);

/** PT-35.3: qué reportes salen solos, a quién, y qué pasó con cada envío. */
export default async function ReportesProgramados() {
  const { client } = await requireAccess(true);
  const [programas, envios] = await Promise.all([
    client
      .from("reportes_programados_erp")
      .select("id,reporte,frecuencia,destinatario,activo")
      .order("activo", { ascending: false })
      .order("creado"),
    client
      .from("reportes_enviados_erp")
      .select("id,programa_id,periodo,estado,intentos,detalle,registrado")
      .order("registrado", { ascending: false })
      .limit(200),
  ]);
  const lista = (programas.data ?? []) as Programa[];
  const porId = new Map(lista.map((p) => [p.id, p]));
  const correo = configCorreo(process.env);
  const conectado = !!correo && correo.modo !== "simulado";
  const falta = ["PGRST205", "42P01"].includes(programas.error?.code ?? "");
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">REPORTES</p>
          <h1>Reportes automáticos</h1>
          <p className="erp-muted">
            Se preparan y se envían por correo cada mañana, sin entrar al
            sistema.
          </p>
        </div>
        <Link className="btn btn-outline" href="/sistema/reportes">
          Todos los reportes
        </Link>
      </header>
      {programas.error ? (
        <section className="erp-panel erp-card" role="status">
          <h2>{falta ? "Por activar" : "No disponible"}</h2>
          <p>
            {falta ? (
              <>
                Falta ejecutar en el editor SQL de Supabase el archivo{" "}
                <code>
                  supabase/aplicar-produccion-reportes-programados.sql
                </code>
                , después del de contabilidad. Mientras tanto, puedes descargar
                cada reporte a mano.
              </>
            ) : (
              "No se pudieron consultar los reportes programados. Recarga la página."
            )}
          </p>
        </section>
      ) : (
        <>
          {!conectado && (
            <p className="erp-notice mb-5" role="status">
              El correo no está conectado: puedes programar, pero no saldrá nada
              hasta{" "}
              <Link className="underline" href="/sistema/configuracion/correo">
                conectar Gmail
              </Link>
              .
            </p>
          )}
          <section className="erp-panel erp-card mb-5">
            <h2>Programar un reporte</h2>
            <ProgramarReporte
              key={lista.length}
              solicitud={randomUUID()}
              opciones={opciones}
            />
          </section>
          <section className="erp-panel erp-card mb-5">
            <h2>Programados ({lista.length})</h2>
            {lista.length ? (
              <ul className="erp-filas">
                {lista.map((p) => (
                  <li key={p.id} className="py-3">
                    <div>
                      <strong>{reportesProgramables[p.reporte].titulo}</strong>{" "}
                      · {p.destinatario}
                      <p className="erp-muted text-sm">
                        {p.activo ? frecuencias[p.frecuencia] : "En pausa"} ·{" "}
                        {reportesProgramables[p.reporte].detalle}
                      </p>
                    </div>
                    <CambiarReporte id={p.id} activo={p.activo} />
                  </li>
                ))}
              </ul>
            ) : (
              <p>Todavía no hay reportes programados.</p>
            )}
            {conectado && lista.some((p) => p.activo) && (
              <div className="mt-4">
                <EnviarAhora />
              </div>
            )}
          </section>
          <section className="erp-panel erp-card">
            <h2>Historial</h2>
            <TablaDatos
              id="reportes-enviados"
              titulo="Reportes enviados"
              archivo="sefting-reportes-enviados"
              vacio="Todavía no se envió ningún reporte."
              columnas={[
                { id: "fecha", titulo: "Fecha", ancho: 20 },
                { id: "reporte", titulo: "Reporte", tipo: "opcion", ancho: 30 },
                { id: "periodo", titulo: "Periodo", ancho: 20 },
                { id: "destino", titulo: "Enviado a", ancho: 32 },
                { id: "estado", titulo: "Estado", tipo: "opcion" },
                { id: "detalle", titulo: "Detalle", ancho: 40 },
                { id: "intentos", titulo: "Intentos", oculta: true },
              ]}
              filas={((envios.data ?? []) as Envio[]).map((e) => {
                const p = porId.get(e.programa_id);
                return {
                  fecha: dateTime.format(new Date(e.registrado)),
                  reporte: p ? reportesProgramables[p.reporte].titulo : "",
                  periodo: nombrePeriodoEnvio(e.periodo),
                  destino: p?.destinatario ?? "",
                  estado: estadosEnvio[e.estado] ?? e.estado,
                  detalle: e.detalle,
                  intentos: String(e.intentos),
                };
              })}
            />
          </section>
        </>
      )}
    </>
  );
}
