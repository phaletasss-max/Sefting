import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import {
  cabeceraTransferencia,
  guiaTransferencia,
  lineaTransferencia,
} from "../src/lib/sistema/transferencias.ts";

test("la guía interna de transferencia genera un PDF con su número", async () => {
  const cabecera = cabeceraTransferencia.parse({
    id: "00000000-0000-4000-8000-000000000901",
    numero: "7",
    origen: "ALM01",
    destino: "SEDE2",
    estado: "recibida_con_diferencias",
    nota: "Reposición semanal",
    enviada: new Date("2026-11-30T15:00:00Z"),
    recibida: "2026-12-01T14:00:00Z",
    nota_recepcion: "Llegó una caja abierta",
    motivo_anulacion: null,
  });
  const lineas = [
    lineaTransferencia.parse({
      orden: 1,
      producto_id: "TR-1",
      cantidad: "4",
      recibida: "3",
      producto: { nombre: "Pastilla de freno", unidad: "UND" },
    }),
  ];
  const pdf = await guiaTransferencia(
    cabecera,
    lineas,
    { ALM01: "Almacén central", SEDE2: "Sede norte" },
    { nombre: "Empresa de prueba", ruc: "20000000001" },
  );
  const documento = await PDFDocument.load(pdf);
  assert.equal(documento.getTitle(), "Guía interna de transferencia TR-7");
  assert.ok(documento.getPageCount() >= 1);
  assert.throws(() =>
    cabeceraTransferencia.parse({ ...cabecera, estado: "perdida" }),
  );
});
