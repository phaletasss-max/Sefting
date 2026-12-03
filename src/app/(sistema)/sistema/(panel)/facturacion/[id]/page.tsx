import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { sol, dateTime } from "@/lib/sistema/taller";
import { demoConfig } from "@/lib/sistema/cpe-demo";
import { discard, emitDemo } from "../actions";
export default async function Preparation({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; demo?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const [r, items, desc, p] = await Promise.all([
    client
      .from("preparaciones_cpe")
      .select("*")
      .eq("id", id.data)
      .maybeSingle(),
    client
      .from("preparacion_cpe_items")
      .select("*")
      .eq("preparacion_id", id.data)
      .order("id"),
    client
      .from("preparacion_cpe_descartes")
      .select("motivo,fecha")
      .eq("preparacion_id", id.data)
      .maybeSingle(),
    searchParams,
  ]);
  const x = r.data;
  if (!x) notFound();
  const e =
    profile.rol === "admin"
      ? await client
          .from("emisiones_cpe_demo")
          .select("id,estado,numero,payload")
          .eq("preparacion_id", x.id)
          .maybeSingle()
      : null;
  const docs = e?.data
    ? await client
        .from("archivos_cpe_demo")
        .select("id,clase,sha256,bytes,objeto")
        .eq("emision_id", e.data.id)
    : null;
  const files = await Promise.all(
    (docs?.data ?? []).map(async (f) => ({
      ...f,
      url: (
        await client.storage
          .from("cpe-demo-privado")
          .createSignedUrl(f.objeto, 60, { download: true })
      ).data?.signedUrl,
    })),
  );
  const cfg = profile.rol === "admin" ? demoConfig(process.env) : null;
  const demoReady = Boolean(
    cfg &&
    cfg.ruc === x.emisor_ruc &&
    cfg.allowed.includes(x.receptor_documento),
  );
  return (
    <>
      <Link href="/sistema/facturacion">Volver a facturación</Link>
      <h1>Preparación de {x.tipo === "01" ? "factura" : "boleta"}</h1>
      <p className="erp-notice">
        DOCUMENTO INTERNO · NO EMITIDO · SIN VALIDEZ TRIBUTARIA
      </p>
      {p.error && (
        <p role="alert">
          Operación no completada.{" "}
          {p.error === "demo_duplicado"
            ? "Ya existe un intento; consulta el estado, no reenvíes."
            : p.error === "demo_config"
              ? "Sandbox no configurado."
              : p.error === "demo_datos"
                ? "Emisor o receptor fuera del entorno demo."
                : p.error === "demo_persistencia"
                  ? "Respuesta no guardada; consulta el mismo comprobante."
                  : p.error === "demo_reserva"
                    ? "Revisa estado, unidades, forma de pago y descuentos."
                    : ""}
        </p>
      )}
      {(items.error || desc.error) && (
        <p role="alert">No se pudo consultar todos los datos.</p>
      )}
      <section className="erp-panel erp-card">
        <p>Estado: {x.estado}</p>
        <p>Referencia interna: {x.id}</p>
        <div className="flex flex-wrap gap-3">
          <a
            className="btn btn-outline"
            href={`/sistema/facturacion/descarga/${x.id}/pdf`}
          >
            Descargar PDF interno
          </a>
          <a
            className="btn btn-outline"
            href={`/sistema/facturacion/descarga/${x.id}/xml`}
          >
            Descargar XML interno
          </a>
        </div>
        <p>Preparado: {dateTime.format(new Date(x.fecha))}</p>
        <p>
          Emisor: {x.emisor_nombre} · RUC {x.emisor_ruc}
        </p>
        <p>{x.emisor_direccion}</p>
        <p>
          Receptor: {x.receptor_nombre} ·{" "}
          {x.receptor_tipo === "6" ? "RUC" : "DNI"} {x.receptor_documento}
        </p>
        <p>
          Forma de pago prevista: {x.forma_pago}
          {x.forma_pago === "credito"
            ? " · Pendiente " +
              sol.format(Number(x.saldo_pendiente)) +
              " · vence " +
              x.vencimiento
            : ""}
        </p>
        <Link href={"/sistema/taller/orden/" + x.orden_id}>
          Orden relacionada
        </Link>
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                {[
                  "Concepto",
                  "Cantidad",
                  "Precio de catálogo",
                  "Descuento",
                  "Base",
                  "IGV",
                  "Total",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.data?.map((i) => (
                <tr key={i.id}>
                  <td>{i.nombre}</td>
                  <td>
                    {i.cantidad} {i.unidad}
                  </td>
                  <td>{sol.format(Number(i.precio_unitario))}</td>
                  <td>{sol.format(Number(i.descuento))}</td>
                  <td>{sol.format(Number(i.subtotal))}</td>
                  <td>{sol.format(Number(i.igv))}</td>
                  <td>{sol.format(Number(i.total))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Precio de catálogo {x.precio_incluye_igv ? "incluye" : "no incluye"}{" "}
          IGV. Subtotal: {sol.format(Number(x.subtotal))} · IGV:{" "}
          {sol.format(Number(x.igv))}
        </p>
        <h2>Total: {sol.format(Number(x.total))}</h2>
        {desc.data && <p>Descarte: {desc.data.motivo}</p>}
      </section>
      {profile.rol === "admin" && (
        <section className="erp-panel erp-card">
          <h2>Emisión electrónica de prueba</h2>
          <p>
            Sandbox NubeFact exclusivamente. No tiene validez tributaria. Solo
            datos de prueba autorizados, contado y líneas sin descuento.
          </p>
          {p.demo && (
            <p role="status">
              {p.demo === "archivos_pendientes"
                ? "Respuesta registrada; faltan archivos. Consulta el mismo comprobante para recuperarlos."
                : "Respuesta registrada. Revisa el estado."}
            </p>
          )}
          {e?.data && (
            <p>
              Serie y número demo: {e.data.payload.serie}-{e.data.numero} ·{" "}
              {e.data.estado === "aceptado_demo"
                ? "Aceptación informada por el entorno demo"
                : "Resultado pendiente de consulta"}
            </p>
          )}
          {files.length > 0 && (
            <div>
              <h3>Archivos demo conservados</h3>
              {files.map((f) => (
                <p key={f.id}>
                  {f.url ? (
                    <a className="underline" href={f.url}>
                      {f.clase.toUpperCase()} (60 s)
                    </a>
                  ) : (
                    f.clase.toUpperCase()
                  )}{" "}
                  · {f.bytes} bytes{" "}
                  <span className="text-xs break-all">SHA-256: {f.sha256}</span>
                </p>
              ))}
            </div>
          )}
          {!demoReady ? (
            <p>
              Credenciales de sandbox no configuradas o documento fuera del
              conjunto de pruebas.
            </p>
          ) : (
            ((x.estado === "preparado" && !e?.data) || e?.data) && (
              <form action={emitDemo} className="erp-form erp-fields">
                <input type="hidden" name="id" value={x.id} />
                <input
                  type="hidden"
                  name="operacion"
                  value={e?.data ? "consultar" : "emitir"}
                />
                <label>
                  Escribe EMITIR DEMO para confirmar
                  <input name="confirmacion" required />
                </label>
                <button className="btn">
                  {e?.data
                    ? "Consultar mismo comprobante demo"
                    : "Emitir en sandbox"}
                </button>
              </form>
            )
          )}
        </section>
      )}
      {profile.rol === "admin" && x.estado === "preparado" && !e?.data && (
        <section className="erp-panel erp-card">
          <h2>Descartar preparación interna</h2>
          <p>
            No es una anulación tributaria. Conserva los datos y permite
            preparar otra versión.
          </p>
          <form action={discard} className="erp-form erp-fields">
            <input type="hidden" name="id" value={x.id} />
            <label>
              Motivo
              <textarea name="motivo" required minLength={2} maxLength={500} />
            </label>
            <button className="btn btn-outline">Descartar</button>
          </form>
        </section>
      )}
    </>
  );
}
