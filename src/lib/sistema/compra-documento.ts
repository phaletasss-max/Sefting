import "server-only";
import { z } from "zod";
import { getCompany } from "@/lib/db/public";
import type { requireAccess } from "./auth";
import {
  cabeceraCompra,
  lineaCompra,
  validarDocumentoCompra,
} from "./compra-control";
import { renderCompra } from "./compra-pdf";
import { prepararLogo } from "./documentos-venta/logo";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

const falla = (status: number, mensaje: string | null = null) => ({
  ok: false as const,
  status,
  mensaje,
});

/** PDF de la orden de compra: el mismo para la descarga y para el correo. */
export async function generarPdfCompra(client: Client, id: string) {
  const [c, l] = await Promise.all([
    client
      .from("compras_erp")
      .select(
        "id,numero,proveedor_nombre,total,creada_en,recibida_en,anulada,motivo_anulacion,referencia_proveedor,vence",
      )
      .eq("id", id)
      .maybeSingle(),
    client
      .from("lineas_compra_erp")
      .select("id,producto_nombre,almacen,cantidad,costo_unitario,subtotal", {
        count: "exact",
      })
      .eq("compra_id", id)
      .order("orden"),
  ]);
  if (c.error || l.error) return falla(500, "No se pudo consultar la orden");
  if (!c.data) return falla(404);
  const cab = cabeceraCompra.safeParse(c.data),
    lineas = z.array(lineaCompra).safeParse(l.data);
  if (
    !cab.success ||
    !lineas.success ||
    l.count !== lineas.data.length ||
    !validarDocumentoCompra(cab.data, lineas.data)
  )
    return falla(
      409,
      "Orden incompleta o importes inconsistentes. Actualiza e intenta nuevamente.",
    );
  const empresa = await getCompany(),
    logo = await prepararLogo({}, false);
  if (!logo || !empresa.name || !/^\d{11}$/.test(empresa.ruc))
    return falla(409, "Configura razón social, RUC y logo");
  return {
    ok: true as const,
    numero: cab.data.numero,
    proveedor: cab.data.proveedor_nombre,
    empresa: empresa.name,
    pdf: await renderCompra(
      cab.data,
      lineas.data,
      { nombre: empresa.name, ruc: empresa.ruc },
      logo,
    ),
  };
}
