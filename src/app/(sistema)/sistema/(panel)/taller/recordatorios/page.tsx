import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { armarMensaje, enlaceWhatsapp } from "@/lib/sistema/plantillas";
import { dateTime } from "@/lib/sistema/taller";
import { fechaCorta, textoVencimiento } from "@/lib/sistema/vencimientos";
import { BotonAviso } from "./aviso";

const plazos = [0, 7, 15, 30] as const;
const fila = z.object({
  mantenimiento_id: z.string(),
  vehiculo_id: z.string(),
  placa: z.string(),
  cliente: z.string(),
  whatsapp: z.string().nullable(),
  detalle: z.string(),
  proxima_fecha: z.string().nullable(),
  proximo_km: z.number().nullable(),
  kilometraje: z.number(),
  dias: z.number().nullable(),
  ultimo_aviso: z.string().nullable(),
});

/** PT-17.2 · Lista diaria de mantenimientos por avisar al cliente. */
export default async function Recordatorios({
  searchParams,
}: {
  searchParams: Promise<{ dias?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol)) notFound();
  const pedido = Number((await searchParams).dias ?? 7);
  const dias = (plazos as readonly number[]).includes(pedido) ? pedido : 7;
  const [lista, plantilla] = await Promise.all([
    client.rpc("mantenimientos_por_avisar_erp", { p_dias: dias }),
    client
      .from("plantillas_mensaje")
      .select("cuerpo")
      .eq("clave", "recordatorio_mantenimiento")
      .maybeSingle(),
  ]);
  const filas = z.array(fila).safeParse(lista.data);
  const cuerpo = plantilla.data?.cuerpo;
  return (
    <>
      <p className="erp-label">TALLER</p>
      <h1>Recordatorios de mantenimiento</h1>
      <Link className="underline" href="/sistema/taller">
        Volver al taller
      </Link>
      <p className="erp-muted">
        Mantenimientos programados que vencen en el plazo o cuyo kilometraje ya
        se alcanzó. El mensaje usa la plantilla «Recordatorio de mantenimiento»
        de Configuración. Se registra el intento de apertura; no se confirma
        el envío ni la entrega.
      </p>
      <nav className="flex flex-wrap gap-2" aria-label="Plazo">
        {plazos.map((p) => (
          <Link
            key={p}
            className={p === dias ? "btn" : "btn btn-outline"}
            href={"/sistema/taller/recordatorios?dias=" + p}
          >
            {p === 0 ? "Hoy y vencidos" : `Próximos ${p} días`}
          </Link>
        ))}
      </nav>
      {lista.error || !filas.success ? (
        <p className="erp-notice" role="alert">
          No se pudo consultar la lista. Si la migración de recordatorios aún no
          se aplicó en la base, pide que se aplique.
        </p>
      ) : !filas.data.length ? (
        <p>No hay mantenimientos por avisar en este plazo.</p>
      ) : (
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th scope="col">Vehículo</th>
                <th scope="col">Cliente</th>
                <th scope="col">Mantenimiento</th>
                <th scope="col">Último intento</th>
                <th scope="col">Avisar</th>
              </tr>
            </thead>
            <tbody>
              {filas.data.map((f) => {
                const href =
                  cuerpo &&
                  enlaceWhatsapp(
                    f.whatsapp,
                    armarMensaje(cuerpo, {
                      cliente: f.cliente,
                      placa: f.placa,
                    }),
                  );
                return (
                  <tr key={f.mantenimiento_id}>
                    <td>
                      <Link
                        className="underline"
                        href={
                          "/sistema/taller/vehiculo/" +
                          f.vehiculo_id +
                          "/mantenimiento"
                        }
                      >
                        {f.placa}
                      </Link>
                    </td>
                    <td>{f.cliente}</td>
                    <td>
                      {f.detalle} · {textoVencimiento(f.dias)}
                      {f.proxima_fecha && <> ({fechaCorta(f.proxima_fecha)})</>}
                      {f.proximo_km !== null && (
                        <span className="erp-muted">
                          {" "}
                          · a los {f.proximo_km} km (hoy {f.kilometraje} km)
                        </span>
                      )}
                    </td>
                    <td>
                      {f.ultimo_aviso
                        ? dateTime.format(new Date(f.ultimo_aviso))
                        : "Sin intento"}
                    </td>
                    <td>
                      {href ? (
                        <BotonAviso
                          mantenimiento={f.mantenimiento_id}
                          href={href}
                        />
                      ) : (
                        <span className="erp-muted">Sin WhatsApp</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
