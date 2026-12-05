import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import type { DatosActaVisita } from "../src/lib/sistema/actas.ts";
import { renderActa } from "../src/lib/sistema/actas-pdf.ts";
import { renderActaCompacta } from "../src/lib/sistema/acta-compacta-pdf.ts";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";
import { fotoParaPdf } from "../src/lib/sistema/evidencias-servidor.ts";
import type { FotoPdf } from "../src/lib/sistema/evidencias-pdf.ts";

const acta = (tipo: "ingreso" | "salida") => ({
  tipo,
  registrada: "2026-12-04T18:00:00Z",
  kilometraje: 100,
  combustible: "1/2",
  observaciones: "",
  revision: { items: {}, detalle: "", objetos: "", llaves: 1 },
  firmante_nombre: "Receptor ficticio",
  firmante_documento: null,
  firmante_calidad: "propietario",
  conforme: tipo === "salida" ? true : null,
  observacion_cliente: null,
  registrada_por: "Responsable ficticio",
});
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
  actas: [acta("ingreso"), acta("salida")],
  cotizacion: null,
  orden: null,
  trabajos: [],
};

async function jpg(color: string) {
  const original = await sharp({
    create: { width: 1600, height: 1200, channels: 3, background: color },
  })
    .jpeg()
    .toBuffer();
  return fotoParaPdf(original);
}

test("el acta impresa lleva las fotos del ingreso y, a la salida, ambas lado a lado", async () => {
  const vistas = [
    "frente",
    "posterior",
    "izquierda",
    "derecha",
    "tablero",
  ] as const;
  const ingreso: FotoPdf[] = await Promise.all(
    vistas.map(async (tipo) => ({
      momento: "ingreso" as const,
      tipo,
      jpg: await jpg("#3a6"),
    })),
  );
  ingreso.push({
    momento: "ingreso",
    tipo: "dano",
    nota: "Rayón en la puerta",
    jpg: await jpg("#a33"),
  });
  const salida: FotoPdf[] = [
    { momento: "salida", tipo: "frente", jpg: await jpg("#36a") },
  ];
  const paginas = async (bytes: Uint8Array) =>
    (await PDFDocument.load(bytes)).getPageCount();

  const base = await paginas(await renderActa(d, "ingreso", null));
  const conFotos = await renderActa(d, "ingreso", null, false, {
    firmas: {},
    fotos: [...ingreso, ...salida],
  });
  assert.equal(await paginas(conFotos), base + 1);

  // Salida: 6 filas (5 vistas + detalle) de pares ingreso/salida, en dos hojas de anexo.
  const baseSalida = await paginas(await renderActa(d, "salida", null));
  const comparada = await renderActa(d, "salida", null, false, {
    firmas: {},
    fotos: [...ingreso, ...salida],
  });
  assert.equal(await paginas(comparada), baseSalida + 2);

  // La compacta también anexa las fotos; una foto dañada se omite sin romper el acta.
  const logo = await prepararLogo({}, false);
  assert.ok(logo);
  const compacta = await renderActaCompacta(
    { ...d, empresa: { ...d.empresa!, ruc: "20000000001" } },
    "ingreso",
    logo,
    {},
    false,
    {
      firmas: {},
      fotos: [
        ...ingreso,
        { momento: "ingreso", tipo: "dano", jpg: new Uint8Array([1, 2, 3]) },
      ],
    },
  );
  assert.equal(await paginas(compacta), 2);
  const soloDanada = await renderActa(d, "ingreso", null, false, {
    firmas: {},
    fotos: [{ momento: "ingreso", tipo: "frente", jpg: new Uint8Array([9]) }],
  });
  assert.equal(await paginas(soloDanada), base);
});
