import assert from "node:assert/strict";
import test from "node:test";
import {
  leerFacturaXml,
  revisarFactura,
} from "../src/lib/sistema/factura-xml.ts";

const xml = (cambios: Record<string, string> = {}) => {
  let t = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:cac" xmlns:cbc="urn:cbc">
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:ID>F001-00000123</cbc:ID>
  <cbc:IssueDate>2026-11-05</cbc:IssueDate>
  <cbc:InvoiceTypeCode listID="0101">01</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>PEN</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyIdentification><cbc:ID schemeID="6">20000000099</cbc:ID></cac:PartyIdentification>
    <cac:PartyLegalEntity><cbc:RegistrationName><![CDATA[Proveedor Ficticio & Hijos SAC]]></cbc:RegistrationName></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party>
    <cac:PartyIdentification><cbc:ID schemeID="6">20000000001</cbc:ID></cac:PartyIdentification>
  </cac:Party></cac:AccountingCustomerParty>
  <cac:PaymentTerms><cbc:ID>FormaPago</cbc:ID><cbc:PaymentMeansID>Credito</cbc:PaymentMeansID></cac:PaymentTerms>
  <cac:PaymentTerms><cbc:ID>FormaPago</cbc:ID><cbc:PaymentMeansID>Cuota001</cbc:PaymentMeansID><cbc:PaymentDueDate>2026-12-05</cbc:PaymentDueDate></cac:PaymentTerms>
  <cac:TaxTotal><cbc:TaxAmount currencyID="PEN">18.50</cbc:TaxAmount>
    <cac:TaxSubtotal><cbc:TaxableAmount>100</cbc:TaxableAmount><cbc:TaxAmount>18.00</cbc:TaxAmount><cac:TaxCategory><cac:TaxScheme><cbc:ID>1000</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>
    <cac:TaxSubtotal><cbc:TaxAmount>0.50</cbc:TaxAmount><cac:TaxCategory><cac:TaxScheme><cbc:ID>7152</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount>100.00</cbc:LineExtensionAmount><cbc:PayableAmount>118.50</cbc:PayableAmount></cac:LegalMonetaryTotal>
  <cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="NIU">2</cbc:InvoicedQuantity><cbc:LineExtensionAmount>100.00</cbc:LineExtensionAmount>
    <cac:PricingReference><cac:AlternativeConditionPrice><cbc:PriceAmount>59.00</cbc:PriceAmount></cac:AlternativeConditionPrice></cac:PricingReference>
    <cac:Item><cbc:Description>Filtro de aceite</cbc:Description></cac:Item><cac:Price><cbc:PriceAmount>50.00</cbc:PriceAmount></cac:Price></cac:InvoiceLine>
</Invoice>`;
  for (const [a, b] of Object.entries(cambios)) t = t.replaceAll(a, b);
  return t;
};
const leer = (t: string) => {
  const r = leerFacturaXml(t);
  assert.ok("factura" in r, JSON.stringify(r));
  return r.factura;
};
const falla = (t: string, error: RegExp) => {
  const r = leerFacturaXml(t);
  assert.ok("error" in r);
  assert.match(r.error, error);
};

test("factura XML: lee proveedor, vencimiento, IGV sin otros tributos y líneas", () => {
  assert.deepEqual(leer(xml()), {
    documento: "F001-00000123",
    emitida: "2026-11-05",
    vence: "2026-12-05",
    moneda: "PEN",
    emisorRuc: "20000000099",
    emisor: "Proveedor Ficticio & Hijos SAC",
    receptorRuc: "20000000001",
    base: 100,
    igv: 18,
    total: 118.5,
    lineas: [
      {
        descripcion: "Filtro de aceite",
        cantidad: 2,
        unidad: "NIU",
        precio: 59,
        importe: 100,
      },
    ],
  });
});

test("factura XML: rechaza otros documentos y datos incompletos", () => {
  falla("hola", /No es el XML/);
  falla("<html><body/></html>", /No es el XML/);
  falla(
    xml({ "<Invoice ": "<CreditNote ", "</Invoice>": "</CreditNote>" }),
    /nota de crédito/,
  );
  falla('<ar:ApplicationResponse xmlns:ar="x"/>', /CDR/);
  falla(xml({ '"0101">01<': '"0101">03<' }), /boleta/);
  falla(xml({ "2026-11-05": "ayer" }), /fecha de emisión/);
  falla(xml({ "118.50</cbc:Pay": "0</cbc:Pay" }), /total/);
  falla(" ".repeat(1024 * 1024 + 1), /1 MB/);
  const externa = leerFacturaXml(
    xml({
      "<Invoice ":
        '<!DOCTYPE x [<!ENTITY e SYSTEM "file:///secreto">]><Invoice ',
      "Filtro de aceite": "&e;",
    }),
  );
  assert.doesNotMatch(JSON.stringify(externa), /root:|secreto/);
});

test("factura XML: bloquea repetidas, otra moneda y otro RUC", () => {
  const f = leer(xml());
  assert.deepEqual(revisarFactura(f, { ruc: "20000000001", repetida: false }), {
    bloqueos: [],
    avisos: [],
  });
  const r = revisarFactura(
    { ...f, moneda: "USD", vence: null, igv: 0 },
    { ruc: "20000000002", repetida: true },
  );
  assert.equal(r.bloqueos.length, 3);
  assert.equal(r.avisos.length, 2);
});
