import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  codigoDocumento,
  columnasDocumento,
  tiposDocumento,
  type DocumentoServicio,
} from "@/lib/sistema/facturacion";
import { dateTime, sol } from "@/lib/sistema/taller";
import { EstadoFiscalVisita } from "@/components/sistema/estado-fiscal-visita";
import { leerComprobantesPermitidos } from "@/lib/sistema/comprobantes-regimen";
import { FormularioDocumento } from "./formulario";

const pageSize = 25;

export default async function Facturacion({
  searchParams,
}: {
  searchParams: Promise<{ visita?: string; pagina?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol)) notFound();
  const params = await searchParams;
  const visita = z.uuid().safeParse(params.visita);
  if (params.visita && !visita.success) notFound();
  const parsedPage = z.coerce
    .number()
    .int()
    .min(1)
    .max(1000000)
    .safeParse(params.pagina);
  const pagina = parsedPage.success ? parsedPage.data : 1;
  const offset = (pagina - 1) * pageSize;
  const docs = client
    .from("documentos_servicio")
    .select(columnasDocumento)
    .order("creado", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + pageSize);
  const [result, ficha, cotizacion, ventaVigente] = await Promise.all([
    visita.success ? docs.eq("visita_id", visita.data) : docs,
    visita.success
      ? client
          .from("visitas")
          .select("id,vehiculos(placa,clientes(nombre,documento))")
          .eq("id", visita.data)
          .maybeSingle()
      : null,
    visita.success
      ? client
          .from("cotizaciones")
          .select("descripcion")
          .eq("visita_id", visita.data)
          .maybeSingle()
      : null,
    visita.success
      ? client
          .from("ventas_taller")
          .select("id")
          .eq("visita_id", visita.data)
          .is("anulada", null)
          .maybeSingle()
      : null,
  ]);
  if (ficha && !ficha.error && !ficha.data) notFound();
  const visit = ficha?.data as
    | {
        id: string;
        vehiculos: {
          placa: string;
          clientes: { nombre: string; documento: string | null } | null;
        } | null;
      }
    | null
    | undefined;
  const formularioId = visit ? randomUUID() : null;
  const permitidos = leerComprobantesPermitidos(
    visit ? (await client.rpc("comprobantes_permitidos_erp")).data : null,
  );
  const documentos = (result.data ?? []) as DocumentoServicio[];
  const paginaUrl = (n: number) =>
    "/sistema/facturacion?" +
    new URLSearchParams({
      ...(visita.success ? { visita: visita.data } : {}),
      pagina: String(n),
    });

  return (
    <>
      <header className="erp-section-header">
        <h1>Facturación de servicios</h1>
        {profile.rol === "admin" && (
          <Link className="btn btn-outline" href="/sistema/facturacion/sunat">
            Conexión SUNAT
          </Link>
        )}
      </header>
      <p>
        Registra constancias internas y borradores de boletas o facturas. Los
        archivos no tienen validez tributaria. Las boletas y facturas
        electrónicas se emiten desde el detalle de cada venta.
      </p>
      {ficha?.error && (
        <p role="alert" className="erp-notice">
          No se pudo cargar la visita.
        </p>
      )}
      {visit && (
        <EstadoFiscalVisita
          client={client}
          venta={ventaVigente?.data?.id ?? null}
          ventaError={!!ventaVigente?.error}
        />
      )}
      {!params.visita && (
        <p>
          <Link className="btn" href="/sistema/ventas">
            Consultar ventas y emitir comprobantes electrónicos
          </Link>
        </p>
      )}
      {visit && formularioId && !ventaVigente?.error && !ventaVigente?.data && (
        <section className="erp-panel erp-card">
          <h2>
            Documento interno (sin venta registrada) · {visit.vehiculos?.placa}
          </h2>
          <Link
            className="underline"
            href={"/sistema/taller/visita/" + visit.id}
          >
            Volver a la visita
          </Link>
          <FormularioDocumento
            key={formularioId}
            id={formularioId}
            visita={visit.id}
            receptor={visit.vehiculos?.clientes?.nombre ?? ""}
            documento={visit.vehiculos?.clientes?.documento ?? ""}
            detalle={(cotizacion?.data?.descripcion ?? "").slice(0, 1000)}
            permitidos={permitidos.permitidos}
            explicacion={permitidos.explicacion}
          />
        </section>
      )}
      {!params.visita ? (
        <p>
          <Link className="underline" href="/sistema/taller#tablero">
            Abre una visita del taller para registrar un documento
          </Link>
        </p>
      ) : (
        <p>
          <Link className="underline" href="/sistema/facturacion">
            Ver todos los documentos
          </Link>
        </p>
      )}
      <section className="erp-panel erp-card">
        <h2>{visit ? "Documentos de la visita" : "Documentos registrados"}</h2>
        {result.error ? (
          <p role="alert" className="erp-notice">
            No se pudo cargar el registro de documentos.
          </p>
        ) : documentos.length === 0 ? (
          <p>No hay documentos en esta página.</p>
        ) : (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Registro</th>
                  <th>Documento</th>
                  <th>Receptor</th>
                  <th>Placa</th>
                  <th>Total</th>
                  <th>Descargas</th>
                </tr>
              </thead>
              <tbody>
                {documentos.slice(0, pageSize).map((doc) => (
                  <tr key={doc.id} id={"doc-" + doc.id}>
                    <td>{dateTime.format(new Date(doc.creado))}</td>
                    <td>
                      {tiposDocumento[doc.tipo]}
                      <br />
                      <small>{codigoDocumento(doc.id)}</small>
                    </td>
                    <td>{doc.receptor}</td>
                    <td>
                      <Link
                        className="underline"
                        href={"/sistema/taller/visita/" + doc.visita_id}
                      >
                        {doc.placa}
                      </Link>
                    </td>
                    <td>{sol.format(doc.total)}</td>
                    <td>
                      {["pdf", "xml"].map((formato) => (
                        <a
                          key={formato}
                          className="underline mr-3"
                          href={`/sistema/facturacion/archivo/${doc.id}/${formato}`}
                          aria-label={`Descargar ${formato.toUpperCase()} de ${codigoDocumento(doc.id)}`}
                        >
                          {formato.toUpperCase()}
                        </a>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pagina > 1 && (
          <Link className="underline mr-4" href={paginaUrl(pagina - 1)}>
            Anterior
          </Link>
        )}
        {documentos.length > pageSize && (
          <Link className="underline" href={paginaUrl(pagina + 1)}>
            Siguiente
          </Link>
        )}
      </section>
    </>
  );
}
