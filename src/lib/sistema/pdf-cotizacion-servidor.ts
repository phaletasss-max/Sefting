import "server-only";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { empresaErp } from "@/lib/sistema/empresa";
import { getCompany } from "@/lib/db/public";
import {
  cotizacionDocumento,
  prepararCotizacionDocumento,
} from "@/lib/sistema/cotizacion-documento";
import { renderCotizacion } from "@/lib/sistema/cotizacion-pdf";
import { prepararLogo } from "@/lib/sistema/documentos-venta/logo";
import { hoyLima } from "@/lib/sistema/seguimiento-cotizaciones";
export async function respuestaPdfCotizacion(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { client, profile } = await requireAccess();
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !["admin", "vendedor", "caja"].includes(profile.rol))
    return new Response(null, { status: 404, headers });
  const q = await client
    .from("resumen_cotizaciones_erp")
    .select(
      "id,codigo,version,origen,creada,vence,estado,condiciones,garantia,subtotal,igv,total,presupuesto_global,motivo_rechazo,cliente,placa,lineas,reemplazada_por,aprobada_nombre,aprobada_en",
    )
    .eq("id", id.data)
    .maybeSingle();
  if (q.error)
    return new Response("No se pudo consultar la cotización.", {
      status: 503,
      headers,
    });
  if (!q.data) return new Response(null, { status: 404, headers });
  const c = cotizacionDocumento.safeParse(q.data);
  if (!c.success)
    return new Response("Los datos de cotización no se pueden verificar.", {
      status: 409,
      headers,
    });
  const [empresa, publica, logo, ids] = await Promise.all([
    empresaErp(client),
    getCompany(),
    prepararLogo({}, false),
    client
      .from("cotizaciones_erp")
      .select("cliente_id,vehiculo_id")
      .eq("id", id.data)
      .maybeSingle(),
  ]);
  if (ids.error || !ids.data)
    return new Response(
      "No se pudieron consultar las referencias de cliente y vehículo.",
      { status: 503, headers },
    );
  const [cl, v] = await Promise.all([
    ids.data.cliente_id
      ? client
          .from("clientes")
          .select("documento,telefono")
          .eq("id", ids.data.cliente_id)
          .maybeSingle()
      : null,
    ids.data.vehiculo_id
      ? client
          .from("vehiculos")
          .select("placa,marca,modelo,anio")
          .eq("id", ids.data.vehiculo_id)
          .maybeSingle()
      : null,
  ]);
  if (
    cl?.error ||
    v?.error ||
    (ids.data.cliente_id && !cl?.data) ||
    (ids.data.vehiculo_id && !v?.data)
  )
    return new Response("No se pudieron consultar los datos relacionados.", {
      status: 503,
      headers,
    });
  const e = empresa ?? {
    nombre: publica.name,
    ruc: publica.ruc,
    direccion: publica.address,
    telefono: publica.phone,
    cuentas_bancarias: null,
  };
  if (!logo || !e.nombre.trim() || !/^\d{11}$/.test(e.ruc))
    return new Response(
      "Configura la razón social, RUC y logo antes de imprimir.",
      { status: 409, headers },
    );
  const documento = prepararCotizacionDocumento(c.data, e, {
    hoy: hoyLima(),
    documento: cl?.data?.documento,
    telefono: cl?.data?.telefono,
    vehiculo: v?.data
      ? [v.data.placa, v.data.marca, v.data.modelo, v.data.anio]
          .filter(Boolean)
          .join(" · ")
      : undefined,
    cuentas: e.cuentas_bancarias,
  });
  if (!documento)
    return new Response(
      "Los importes de las líneas no coinciden con el total registrado.",
      { status: 409, headers },
    );
  const pdf = await renderCotizacion(documento, logo);
  headers.set("Content-Type", "application/pdf");
  headers.set(
    "Content-Disposition",
    (new URL(req.url).searchParams.get("descargar") === "1"
      ? "attachment"
      : "inline") +
      '; filename="' +
      c.data.codigo +
      "-v" +
      c.data.version +
      '.pdf"',
  );
  return new Response(Buffer.from(pdf), { headers });
}
