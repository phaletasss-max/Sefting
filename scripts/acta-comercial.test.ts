import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import {
  lineasConformidad,
  coincideDetalle,
  textoConstancia,
} from "../src/lib/sistema/acta-comercial.ts";
import { renderActaCompacta } from "../src/lib/sistema/acta-compacta-pdf.ts";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";
import type { DatosActaVisita } from "../src/lib/sistema/actas.ts";
import {
  ventaParaDocumento,
  type DatosDocumentoVenta,
} from "../src/lib/sistema/documentos-venta/desde-venta.ts";
const d: DatosActaVisita = {
  visita: {
    id: "visita-ficticia",
    ingreso: "2026-12-04T14:00:00Z",
    salida: "2026-12-04T18:00:00Z",
    estado: "entregado",
  },
  empresa: {
    nombre: "Empresa ficticia",
    nombre_comercial: "Prueba",
    ruc: "00000000000",
    direccion: "",
    telefono: "",
  },
  cliente: { nombre: "Cliente ficticio", documento: null, telefono: null },
  vehiculo: {
    placa: "PRUEBA",
    marca: "Marca",
    modelo: "Modelo",
    anio: 2020,
    color: null,
    vin: null,
  },
  actas: [
    {
      tipo: "salida",
      registrada: "2026-12-04T18:00:00Z",
      kilometraje: 100,
      combustible: "1/2",
      observaciones: "Revisar en dos semanas",
      revision: { items: {}, detalle: "", objetos: "", llaves: 1 },
      firmante_nombre: "Receptor ficticio",
      firmante_documento: null,
      firmante_calidad: "propietario",
      conforme: true,
      observacion_cliente: null,
      registrada_por: "Responsable ficticio",
    },
  ],
  cotizacion: {
    descripcion: "Cambio de aceite y trabajo pospuesto",
    rechazada: false,
    motivo_rechazo: null,
  },
  orden: null,
  trabajos: [
    { tipo: "servicio", descripcion: "Cambio de aceite", cantidad: 1 },
    { tipo: "repuesto", descripcion: "Filtro", cantidad: 2 },
  ],
};
const v: DatosDocumentoVenta = {
  venta: {
    id: "venta-ficticia",
    numero: 1,
    cliente: "Cliente ficticio",
    documento: null,
    placa: "PRUEBA",
    subtotal: 100,
    igv: 18,
    total: 118,
    registrada: "2026-12-04T17:00:00Z",
    anulada: null,
    telefono: null,
    atendido_por: null,
  },
  items: d.trabajos.map((x, i) => ({
    orden: i + 1,
    tipo: x.tipo as "servicio" | "repuesto",
    descripcion: x.descripcion,
    cantidad: x.cantidad,
    subtotal: 50,
    unidad: null,
  })),
  cobros: [],
  devuelto: 0,
  emisor: null,
  cpe: null,
};
test("conformidad usa las mismas descripciones y cantidades de venta, sin incluir cotizado pospuesto", () => {
  assert.ok(coincideDetalle(d, v));
  assert.deepEqual(
    lineasConformidad(v),
    ventaParaDocumento(v, "nota").lineas.map((l) => ({
      cantidad: l.cantidad,
      unidad: l.unidad === "ZZ" ? "SERV" : "UND",
      descripcion: l.descripcion,
    })),
  );
  // La devolución posterior no impide imprimir lo entregado.
  assert.ok(lineasConformidad({ ...v, devuelto: 1 })?.length);
  assert.equal(
    lineasConformidad({ ...v, venta: { ...v.venta, anulada: "2026-12-04" } }),
    null,
  );
  assert.equal(
    coincideDetalle(
      {
        ...d,
        trabajos: [
          ...d.trabajos,
          { tipo: "servicio", descripcion: "Pospuesto", cantidad: 1 },
        ],
      },
      v,
    ),
    false,
  );
});
test("acta compacta y plantillas generan A4; detalle extenso pagina", async () => {
  const logo = await prepararLogo({}, false);
  assert.ok(logo);
  const lineas = lineasConformidad(v)!;
  const pdf = await PDFDocument.load(
    await renderActaCompacta(d, "salida", logo, { lineas, venta: "NV-1" }),
  );
  assert.equal(pdf.getPageCount(), 1);
  for (const tipo of ["ingreso", "salida"] as const) {
    const p = await PDFDocument.load(
      await renderActaCompacta({ ...d, actas: [] }, tipo, logo, {}, true),
    );
    assert.equal(p.getPageCount(), 1);
  }
  const largo = await PDFDocument.load(
    await renderActaCompacta(d, "salida", logo, {
      lineas: Array.from({ length: 100 }, () => ({
        cantidad: 1,
        unidad: "SERV",
        descripcion: "Servicio ficticio " + "detalle ".repeat(20),
      })),
    }),
  );
  assert.ok(largo.getPageCount() > 1);
  assert.ok(largo.getPages().every((p) => Math.abs(p.getWidth() - 595.28) < 1));
});

test("ocho líneas habituales y referencias completas caben en A4", async () => {
  const logo = await prepararLogo({}, false);
  assert.ok(logo);
  const ref = "00000000-0000-4000-8000-000000000001";
  const lineas = Array.from({ length: 8 }, (_, i) => ({
    cantidad: 1,
    unidad: i % 2 ? "UND" : "SERV",
    descripcion:
      i === 4
        ? "Mantenimiento del sistema de refrigeración y cambio de mangueras"
        : "Servicio o repuesto ficticio " + (i + 1),
  }));
  const bytes = await renderActaCompacta(
    { ...d, visita: { ...d.visita, id: ref } },
    "salida",
    logo,
    {
      acta: ref,
      cotizacion: ref,
      orden: ref,
      venta: "NV01-000001",
      comprobante: "B001-000001 (aceptado, prueba)",
      lineas,
    },
  );
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
});

test("constancia usa empresa y cliente reales del registro sin afirmar cumplimiento total", () => {
  const texto = textoConstancia(d, { lineas: lineasConformidad(v)! }).join(" ");
  assert.match(texto, /Empresa ficticia/);
  assert.match(texto, /Cliente ficticio/);
  assert.match(texto, /recibir conforme/);
  assert.match(texto, /detalle de venta/);
  assert.doesNotMatch(texto, /100\s*%/);
  const no = { ...d, actas: d.actas.map((a) => ({ ...a, conforme: false })) };
  assert.match(textoConstancia(no, {}).join(" "), /observaciones registradas/);
  assert.doesNotMatch(textoConstancia(no, {}).join(" "), /recibir conforme/);
  assert.doesNotMatch(
    textoConstancia({ ...d, actas: [] }, {}, true).join(" "),
    /declara recibir conforme/,
  );
});

test("el acta compacta lista los puntos con daño o faltante, al ingreso y a la salida", async () => {
  const { puntosConObservacion, puntosRevision } =
    await import("../src/lib/sistema/actas.ts");
  const items = Object.fromEntries(
    puntosRevision.map(([k]) => [k, "bien"]),
  ) as Record<string, "bien" | "danado" | "falta">;
  items.espejos = "falta";
  items.radio = "danado";
  const revision = {
    items,
    detalle: "Espejo derecho ausente; radio sin encender",
    objetos: "Tarjeta de propiedad",
    llaves: 2,
    danos: [
      {
        zona: "capo" as const,
        tipo: "rayon" as const,
        observacion: "Rayón de 10 cm",
      },
    ],
  };
  assert.deepEqual(puntosConObservacion(revision), [
    "Espejos: Falta",
    "Radio o pantalla: Con daño",
  ]);
  const logo = await prepararLogo({}, false);
  assert.ok(logo);
  for (const tipo of ["ingreso", "salida"] as const) {
    const con = {
      ...d,
      actas: [{ ...d.actas[0], tipo, revision }],
    };
    const pdf = await PDFDocument.load(
      await renderActaCompacta(con, tipo, logo, {
        lineas: lineasConformidad(v)!,
      }),
    );
    assert.equal(pdf.getPageCount(), 1);
  }
});
