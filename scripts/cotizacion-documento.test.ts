import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { prepararCotizacionDocumento } from "../src/lib/sistema/cotizacion-documento.ts";
import { renderCotizacion } from "../src/lib/sistema/cotizacion-pdf.ts";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";
const empresa = {
  nombre: "Empresa ficticia",
  ruc: "20123456789",
  direccion: "Dirección ficticia",
  telefono: "999000000",
};
const id = "00000000-0000-4000-8000-000000000001";
const datos = {
  id,
  codigo: "COT-000123",
  version: 2,
  origen: "taller",
  creada: "2026-12-07T15:00:00Z",
  vence: "2026-12-14",
  estado: "enviada",
  condiciones: "Al contado",
  garantia: "30 días",
  subtotal: "125.00",
  igv: "18.00",
  total: "143.00",
  presupuesto_global: false,
  motivo_rechazo: null,
  cliente: "Cliente ficticio",
  placa: "PRUEBA",
  reemplazada_por: null,
  aprobada_nombre: null,
  aprobada_en: null,
  lineas: [
    {
      descripcion: "Cambio de aceite",
      cantidad: 1,
      unidad: "SERV",
      precio_unitario: 118,
      descuento: 0,
      afectacion: "gravado",
      subtotal: 100,
      igv: 18,
      total: 118,
    },
    {
      descripcion: "Filtro ficticio",
      cantidad: 2,
      unidad: "NIU",
      precio_unitario: 13,
      descuento: 1,
      afectacion: "exonerado",
      subtotal: 25,
      igv: 0,
      total: 25,
    },
  ],
};
const extras = {
  hoy: "2026-12-07",
  documento: "12345678",
  vehiculo: "PRUEBA · Marca ficticia",
  cuentas: "Cuenta ficticia de pago",
};
test("PDF usa exactamente la versión y totales registrados, incluyendo descuentos", () => {
  const d = prepararCotizacionDocumento(datos, empresa, extras);
  assert.ok(d);
  assert.equal(d.referencia, "COT-000123 / versión 2");
  assert.equal(d.total, 143);
  assert.equal(d.lineas[1].cantidad, "2");
  assert.equal(d.lineas[1].total, 25);
  assert.equal(d.descuento, 1);
  assert.equal(d.cuentas, extras.cuentas);
  assert.equal(d.firmaAceptacion, true);
  assert.equal(
    prepararCotizacionDocumento({ ...datos, total: 142.99 }, empresa, extras),
    null,
  );
  assert.equal(
    prepararCotizacionDocumento(
      {
        ...datos,
        lineas: [{ ...datos.lineas[0], igv: 17.99 }, datos.lineas[1]],
      },
      empresa,
      extras,
    ),
    null,
  );
  assert.equal(
    prepararCotizacionDocumento({ ...datos, lineas: [] }, empresa, extras),
    null,
  );
});
test("no presenta como vigente una versión vencida, reemplazada o rechazada", () => {
  const v = prepararCotizacionDocumento(datos, empresa, {
    ...extras,
    hoy: "2026-12-15",
  });
  assert.equal(v?.estado, "VENCIDA");
  assert.equal(v?.firmaAceptacion, false);
  const r = prepararCotizacionDocumento(
    { ...datos, reemplazada_por: id },
    empresa,
    extras,
  );
  assert.match(r?.estado ?? "", /REEMPLAZADA/);
  assert.equal(r?.firmaAceptacion, false);
  assert.equal(
    prepararCotizacionDocumento(
      { ...datos, estado: "rechazada", motivo_rechazo: "No acepta" },
      empresa,
      extras,
    )?.firmaAceptacion,
    false,
  );
  const a = prepararCotizacionDocumento(
    {
      ...datos,
      estado: "aprobada",
      aprobada_nombre: "Cliente ficticio",
      aprobada_en: "2026-12-07T17:00:00Z",
    },
    empresa,
    extras,
  );
  assert.match(a?.aceptacion ?? "", /Cliente ficticio/);
  assert.equal(a?.firmaAceptacion, false);
});
test("PDF A4 normal y paginado con cien líneas, sin descartar importes", async () => {
  const logo = await prepararLogo({}, false);
  assert.ok(logo);
  const d = prepararCotizacionDocumento(datos, empresa, extras);
  assert.ok(d);
  const pdf = await PDFDocument.load(await renderCotizacion(d, logo));
  assert.equal(pdf.getPageCount(), 1);
  assert.ok(Math.abs(pdf.getPage(0).getWidth() - 595.28) < 0.01);
  const ocho = {
    ...d,
    lineas: Array.from({ length: 8 }, (_, i) => ({
      ...d.lineas[0],
      descripcion: "Servicio ficticio " + (i + 1),
    })),
    subtotal: 800,
    igv: 144,
    total: 944,
    descuento: 0,
  };
  assert.equal(
    (await PDFDocument.load(await renderCotizacion(ocho, logo))).getPageCount(),
    1,
  );
  const largo = {
    ...d,
    lineas: Array.from({ length: 100 }, (_, i) => ({
      ...d.lineas[0],
      descripcion:
        "Servicio ficticio " +
        (i + 1) +
        " de mantenimiento y revisión general con detalle adicional",
    })),
    subtotal: 10000,
    igv: 1800,
    total: 11800,
  };
  assert.ok(
    (
      await PDFDocument.load(await renderCotizacion(largo, logo))
    ).getPageCount() > 1,
  );
});
