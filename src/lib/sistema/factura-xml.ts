/** Lee la factura electrónica de un proveedor (XML UBL 2.1 de SUNAT), PT-37.1. */
import { load } from "cheerio";
import { z } from "zod";

export const maximoXml = 1024 * 1024;

const importe = z.coerce.number().finite().min(0).max(9999999999.99);
const factura = z.object({
  documento: z.string().regex(/^[A-Z0-9]{4}-\d{1,8}$/, "serie y número"),
  emitida: z.iso.date({ error: "fecha de emisión" }),
  vence: z.iso.date().nullable(),
  moneda: z.string().regex(/^[A-Z]{3}$/, "moneda"),
  emisorRuc: z.string().regex(/^\d{11}$/, "RUC del proveedor"),
  emisor: z.string().min(2, "nombre del proveedor").max(240),
  receptorRuc: z.string(),
  base: importe,
  igv: importe,
  total: importe.refine((v) => v > 0, "total"),
  lineas: z
    .array(
      z.object({
        descripcion: z.string(),
        cantidad: importe,
        unidad: z.string(),
        /** Precio unitario con IGV; null si el XML no lo trae. */
        precio: importe.nullable(),
        importe: importe,
      }),
    )
    .max(500),
});
export type FacturaXml = z.infer<typeof factura>;

export function leerFacturaXml(
  xml: string,
): { factura: FacturaXml } | { error: string } {
  if (xml.length > maximoXml) return { error: "El archivo supera 1 MB." };
  // El analizador no resuelve entidades externas ni descarga nada.
  const $ = load(xml, { xml: true });
  const raiz = $.root().children();
  const tipo = (raiz.prop("tagName") ?? "").split(":").pop()?.toLowerCase();
  if (tipo === "applicationresponse")
    return {
      error:
        "Ese archivo es la constancia de SUNAT (CDR). Sube el XML de la factura.",
    };
  if (tipo === "creditnote" || tipo === "debitnote")
    return { error: "Es una nota de crédito o débito, no una factura." };
  if (tipo !== "invoice")
    return { error: "No es el XML de una factura electrónica de SUNAT." };
  const texto = (base: ReturnType<typeof $>, ruta: string) => {
    let n = base;
    for (const paso of ruta.split("/"))
      n = n.children(paso.replace(":", "\\:")).first() as typeof n;
    return n.text().replace(/\s+/g, " ").trim();
  };
  const clase = texto(raiz as never, "cbc:InvoiceTypeCode");
  if (clase && clase !== "01")
    return {
      error:
        clase === "03"
          ? "Es una boleta: no da crédito de IGV. Regístrala a mano como gasto."
          : "Solo se leen facturas (tipo 01).",
    };
  const r = raiz as unknown as ReturnType<typeof $>;
  const parte = (rol: string) => {
    const p = r.children(`cac\\:${rol}`).children("cac\\:Party").first();
    return {
      ruc: texto(p, "cac:PartyIdentification/cbc:ID"),
      nombre:
        texto(p, "cac:PartyLegalEntity/cbc:RegistrationName") ||
        texto(p, "cac:PartyName/cbc:Name"),
    };
  };
  const emisor = parte("AccountingSupplierParty"),
    receptor = parte("AccountingCustomerParty");
  const plazos = r
    .children("cac\\:PaymentTerms")
    .children("cbc\\:PaymentDueDate")
    .toArray()
    .map((e) => $(e).text().trim())
    .sort();
  // En factoring o detracción hay otros impuestos: el IGV es el tributo 1000.
  const igv = r
    .children("cac\\:TaxTotal")
    .first()
    .children("cac\\:TaxSubtotal")
    .toArray()
    .filter(
      (e) =>
        texto($(e) as never, "cac:TaxCategory/cac:TaxScheme/cbc:ID") === "1000",
    )
    .reduce((s, e) => s + Number(texto($(e) as never, "cbc:TaxAmount")), 0);
  const datos = factura.safeParse({
    documento: texto(r, "cbc:ID").toUpperCase(),
    emitida: texto(r, "cbc:IssueDate"),
    vence: texto(r, "cbc:DueDate") || plazos.at(-1) || null,
    moneda: texto(r, "cbc:DocumentCurrencyCode"),
    emisorRuc: emisor.ruc,
    emisor: emisor.nombre,
    receptorRuc: receptor.ruc,
    base:
      texto(r, "cac:LegalMonetaryTotal/cbc:TaxExclusiveAmount") ||
      texto(r, "cac:LegalMonetaryTotal/cbc:LineExtensionAmount"),
    igv: Math.round(igv * 100) / 100,
    total: texto(r, "cac:LegalMonetaryTotal/cbc:PayableAmount"),
    lineas: r
      .children("cac\\:InvoiceLine")
      .toArray()
      .map((e) => {
        const l = $(e) as unknown as ReturnType<typeof $>;
        const cantidad = l.children("cbc\\:InvoicedQuantity").first();
        return {
          descripcion: texto(l, "cac:Item/cbc:Description").slice(0, 240),
          cantidad: cantidad.text(),
          unidad: cantidad.attr("unitCode") ?? "",
          precio:
            texto(
              l,
              "cac:PricingReference/cac:AlternativeConditionPrice/cbc:PriceAmount",
            ) || null,
          importe: texto(l, "cbc:LineExtensionAmount"),
        };
      }),
  });
  if (!datos.success)
    return {
      error: `No se pudo leer un dato de la factura: ${datos.error.issues[0].message}.`,
    };
  return { factura: datos.data };
}

/** Lo que una persona debe revisar antes de registrar. Los bloqueos impiden continuar. */
export function revisarFactura(
  f: FacturaXml,
  d: { ruc: string | null; repetida: boolean },
) {
  const bloqueos: string[] = [],
    avisos: string[] = [];
  if (d.repetida)
    bloqueos.push(
      `La factura ${f.documento} de este proveedor ya está registrada.`,
    );
  if (f.moneda !== "PEN")
    bloqueos.push(
      `La factura está en ${f.moneda}. Regístrala a mano con su importe en soles.`,
    );
  if (d.ruc && f.receptorRuc !== d.ruc)
    bloqueos.push(
      `La factura es para el RUC ${f.receptorRuc || "(sin RUC)"}, no para la empresa.`,
    );
  if (!d.ruc)
    avisos.push(
      "Registra el RUC de la empresa para comprobar el destinatario.",
    );
  if (!f.vence)
    avisos.push("No indica vencimiento: se usó la fecha de emisión.");
  if (!f.igv) avisos.push("No tiene IGV: no la marques con crédito fiscal.");
  return { bloqueos, avisos };
}
