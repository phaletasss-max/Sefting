import Link from "next/link";
import { FiltroListado } from "@/components/sistema/filtro-listado";
import { TablaDatos } from "@/components/sistema/tabla-datos";
import { requireAccess } from "@/lib/sistema/auth";
import {
  bandejaCorreos,
  estadosEnvioCorreo,
  nombreDocumento,
  nombresClase,
  rangoBandeja,
  rutaDocumento,
} from "@/lib/sistema/correos-enviados";
import { diaLima } from "@/lib/sistema/cxc";
import { filtrosListado } from "@/lib/sistema/demo-ruc";
import { dateTime } from "@/lib/sistema/taller";
import { RevisarCorreo } from "./revisar";

/** PT-34.3: todo lo que salió por correo, a quién, quién lo pidió y qué falta revisar. */
export default async function CorreosEnviados({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client } = await requireAccess(true);
  const rango = rangoBandeja(
    filtrosListado(await searchParams),
    diaLima(new Date()),
  );
  const q = await client.rpc("correos_enviados_erp", {
    p_desde: rango.desde,
    p_hasta: rango.hasta,
  });
  const r = bandejaCorreos.safeParse(q.data);
  const falta = ["PGRST202", "42883"].includes(q.error?.code ?? "");
  const porRevisar = r.success
    ? r.data.filas.filter((f) => f.estado === "incierto")
    : [];
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">CORREO</p>
          <h1>Correos enviados</h1>
          <p className="erp-muted">
            Cotizaciones, comprobantes, actas, estados de cuenta, órdenes de
            compra y reportes.
          </p>
        </div>
        <Link className="btn btn-outline" href="/sistema/configuracion/correo">
          Conexión
        </Link>
      </header>
      {q.error || !r.success ? (
        <section className="erp-panel erp-card" role="status">
          <h2>{falta ? "Por activar" : "No disponible"}</h2>
          <p>
            {falta ? (
              <>
                Falta ejecutar en el editor SQL de Supabase el archivo{" "}
                <code>supabase/aplicar-produccion-correo-documentos.sql</code>,
                después del de reportes programados.
              </>
            ) : (
              "No se pudieron consultar los correos. Recarga la página."
            )}
          </p>
        </section>
      ) : (
        <>
          {porRevisar.length > 0 && (
            <section className="erp-panel erp-card mb-5">
              <h2>Por revisar ({porRevisar.length})</h2>
              <p className="erp-muted">
                No llegó la confirmación del envío. Búscalo en la carpeta
                Enviados del correo del negocio. Si no está, se podrá enviar
                otra vez.
              </p>
              <ul className="erp-filas">
                {porRevisar.map((f) => (
                  <li key={f.id} className="py-3">
                    <div>
                      <Link
                        className="underline font-semibold"
                        href={rutaDocumento(f)}
                      >
                        {nombresClase[f.clase] ?? f.clase} {nombreDocumento(f)}
                      </Link>
                      <p className="erp-muted text-sm">
                        {dateTime.format(new Date(f.registrada))} ·{" "}
                        {f.destinatario ?? "Destinatario no guardado"}
                      </p>
                    </div>
                    <RevisarCorreo id={f.id} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="erp-panel erp-card">
            <h2>Historial</h2>
            <FiltroListado filtros={rango} demoRuc={false} />
            {r.data.total > r.data.filas.length && (
              <p className="erp-notice" role="status">
                Hay {r.data.total} correos y se muestran {r.data.filas.length}.
                Elige menos días.
              </p>
            )}
            <TablaDatos
              id="correos-enviados"
              titulo="Correos enviados"
              archivo="sefting-correos-enviados"
              vacio="No se envió ningún correo en estas fechas."
              columnas={[
                { id: "dia", titulo: "Fecha", tipo: "fecha" },
                { id: "hora", titulo: "Hora", ancho: 10 },
                { id: "clase", titulo: "Tipo", tipo: "opcion", ancho: 20 },
                {
                  id: "documento",
                  titulo: "Documento",
                  enlace: "ruta",
                  ancho: 32,
                },
                { id: "destino", titulo: "Enviado a", ancho: 32 },
                { id: "pedido", titulo: "Pedido por", tipo: "opcion" },
                { id: "estado", titulo: "Estado", tipo: "opcion", ancho: 20 },
              ]}
              filas={r.data.filas.map((f) => ({
                dia: diaLima(new Date(f.registrada)),
                hora: new Date(f.registrada).toLocaleTimeString("es-PE", {
                  timeZone: "America/Lima",
                  hour: "2-digit",
                  minute: "2-digit",
                }),
                clase: nombresClase[f.clase] ?? f.clase,
                documento: nombreDocumento(f) || "Ver",
                ruta: rutaDocumento(f),
                destino: f.destinatario ?? "No se guardó",
                pedido: f.pedido_por ?? "Automático",
                estado: estadosEnvioCorreo[f.estado] ?? f.estado,
              }))}
            />
          </section>
        </>
      )}
    </>
  );
}
