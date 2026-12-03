import Link from "next/link";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { sol } from "@/lib/sistema/taller";
import { prepare } from "./actions";
export default async function Billing({
  searchParams,
}: {
  searchParams: Promise<{
    orden?: string;
    error?: string;
    q?: string;
    pagina?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const p = await searchParams;
  const order = z.uuid().safeParse(p.orden),
    q = z.string().trim().max(80).catch("").parse(p.q),
    n = z.coerce.number().int().min(1).max(10000).catch(1).parse(p.pagina);
  const selected = order.success
    ? client
        .from("ordenes_trabajo")
        .select("id,correlativo,placa,cotizacion_id,cancelada_en")
        .eq("id", order.data)
        .maybeSingle()
    : Promise.resolve({ data: null, error: null });
  let docs = client
    .from("preparaciones_cpe")
    .select("id,tipo,estado,receptor_nombre,total,fecha")
    .order("fecha", { ascending: false })
    .range((n - 1) * 25, n * 25);
  if (q)
    docs = docs.ilike("receptor_nombre", "%" + q.replace(/[%_]/g, "") + "%");
  const [o, r, orders] = await Promise.all([
    selected,
    docs,
    client
      .from("ordenes_trabajo")
      .select("id,correlativo,placa")
      .is("cancelada_en", null)
      .not("cotizacion_id", "is", null)
      .order("creada", { ascending: false })
      .limit(50),
  ]);
  return (
    <>
      <h1>Facturación electrónica</h1>
      <p className="erp-notice" role="status">
        Las preparaciones internas se pueden descargar en PDF y XML. No tienen
        validez tributaria.
      </p>
      <div className="flex flex-wrap gap-3">
        <a
          className="btn btn-outline"
          href={basePath + "/descarga/muestra/pdf"}
        >
          PDF de muestra
        </a>
        <a
          className="btn btn-outline"
          href={basePath + "/descarga/muestra/xml"}
        >
          XML de muestra
        </a>
        {profile.rol === "admin" && (
          <Link className="btn btn-outline" href={basePath + "/configuracion"}>
            Configurar emisión
          </Link>
        )}
      </div>
      {p.error && (
        <p role="alert" className="erp-notice">
          {p.error}
        </p>
      )}
      {(r.error || orders.error || o.error) && (
        <p role="alert">No se pudo consultar todos los datos.</p>
      )}
      <section className="erp-panel erp-card">
        <h2>Preparar factura o boleta</h2>
        <p>
          Usa una orden vinculada a cotización aprobada. Solo operaciones
          gravadas al 18% conciliadas. Confirmar receptor y forma de pago; no
          registra un cobro.
        </p>
        <form action={prepare} className="erp-form erp-fields">
          <input type="hidden" name="solicitud" value={randomUUID()} />
          <label>
            Orden
            <select name="orden" defaultValue={o.data?.id ?? ""} required>
              <option value="">Seleccionar</option>
              {o.data && !orders.data?.some((x) => x.id === o.data?.id) && (
                <option value={o.data.id}>
                  {o.data.correlativo ?? o.data.id} · {o.data.placa}
                </option>
              )}
              {orders.data?.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.correlativo ?? x.id} · {x.placa}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tipo
            <select name="tipo">
              <option value="01">Factura</option>
              <option value="03">Boleta</option>
            </select>
          </label>
          <label>
            Documento receptor
            <select name="doc_tipo">
              <option value="6">RUC</option>
              <option value="1">DNI</option>
            </select>
          </label>
          <label>
            Número de documento
            <input
              name="documento"
              inputMode="numeric"
              pattern="[0-9]{8,11}"
              required
              maxLength={11}
            />
          </label>
          <label>
            Nombre o razón social
            <input name="nombre" required minLength={2} maxLength={120} />
          </label>
          <label>
            Forma de pago
            <select name="forma">
              <option value="contado">Contado</option>
              <option value="credito">Crédito (solo factura, una cuota)</option>
            </select>
          </label>
          <label>
            Saldo pendiente (solo crédito)
            <input name="pendiente" type="number" min="0" step="0.01" />
          </label>
          <label>
            Vencimiento (solo crédito)
            <input name="vencimiento" type="date" />
          </label>
          <button className="btn">Preparar documento interno</button>
        </form>
      </section>
      <section className="erp-panel erp-card">
        <h2>Preparaciones registradas</h2>
        <form action={basePath} className="erp-form erp-fields">
          <label>
            Buscar receptor
            <input name="q" defaultValue={q} maxLength={80} />
          </label>
          <button className="btn">Buscar</button>
        </form>
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Receptor</th>
                <th>Total</th>
                <th>Estado</th>
                <th>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {r.data?.slice(0, 25).map((x) => (
                <tr key={x.id}>
                  <td>{x.tipo === "01" ? "Factura" : "Boleta"}</td>
                  <td>{x.receptor_nombre}</td>
                  <td>{sol.format(Number(x.total))}</td>
                  <td>{x.estado} · no emitido</td>
                  <td>
                    <Link href={basePath + "/" + x.id}>Abrir</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!r.data?.length && !r.error && <p>No hay preparaciones.</p>}
        <nav className="flex gap-3">
          {n > 1 && (
            <Link
              href={
                basePath +
                "?" +
                new URLSearchParams({ q, pagina: String(n - 1) })
              }
            >
              Anterior
            </Link>
          )}
          {(r.data?.length ?? 0) > 25 && n < 10000 && (
            <Link
              href={
                basePath +
                "?" +
                new URLSearchParams({ q, pagina: String(n + 1) })
              }
            >
              Siguiente
            </Link>
          )}
        </nav>
      </section>
    </>
  );
}
const basePath = "/sistema/facturacion";
