import assert from "node:assert/strict";
import { test } from "node:test";
import {
  validarDanos,
  zonasDano,
  tiposDano,
  vistasLaterales,
  marcasLaterales,
  type DanoVehiculo,
} from "../src/lib/sistema/danos-vehiculo.ts";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  dibujarDiagramaDanos,
  numeroZona,
} from "../src/lib/sistema/diagrama-danos-pdf.ts";
test("mapa admite todos los tipos en todas las zonas y daños repetidos", () => {
  for (const [zona] of zonasDano)
    for (const [tipo] of tiposDano)
      assert.deepEqual(validarDanos([{ zona, tipo, observacion: " golpe " }]), [
        { zona, tipo, observacion: "golpe" },
      ]);
  const d = { zona: "capo", tipo: "rayon", observacion: "Raya" };
  assert.equal(validarDanos([d, d]).length, 2);
  assert.throws(() => validarDanos(Array(31).fill(d)));
  assert.throws(() => validarDanos([{ ...d, observacion: " " }]));
  assert.throws(() => validarDanos([{ ...d, observacion: "x".repeat(301) }]));
  assert.throws(() => validarDanos([{ ...d, zona: "inventada" }]));
});

test("las vistas laterales reutilizan las zonas persistidas y sus identificadores", () => {
  assert.deepEqual(vistasLaterales.flatMap((v) => v.zonas).sort(), [
    "derecho_delantero",
    "derecho_trasero",
    "izquierdo_delantero",
    "izquierdo_trasero",
  ]);
  for (const v of vistasLaterales)
    for (const k of v.zonas) assert.ok(zonasDano.some((z) => z[0] === k));
  assert.equal(marcasLaterales.length, 2);
  assert.ok(marcasLaterales[0][0] < marcasLaterales[1][0]);
});

test("el acta impresa dibuja la silueta con las zonas dañadas numeradas", async () => {
  const doc = await PDFDocument.create();
  const fuente = await doc.embedFont(StandardFonts.Helvetica);
  const marcas = (danos: DanoVehiculo[], vacio = false) => {
    const textos: string[] = [];
    let rellenas = 0;
    const pagina = {
      drawCircle: (o: { color?: { red: number } }) => {
        if (o.color && o.color.red < 0.6) rellenas++;
      },
      drawRectangle: () => {},
      drawLine: () => {},
      drawText: (t: string) => textos.push(t),
    };
    dibujarDiagramaDanos(pagina as never, fuente, 40, 700, danos, vacio);
    return { rellenas, textos };
  };
  const conDanos = marcas([
    { zona: "capo", tipo: "rayon", observacion: "Raya" },
    { zona: "izquierdo_delantero", tipo: "abolladura", observacion: "Golpe" },
  ]);
  // Capó en la vista superior; lateral izquierdo delantero arriba y en su perfil.
  assert.equal(conDanos.rellenas, 3);
  assert.ok(conDanos.textos.includes(String(numeroZona("capo"))));
  assert.ok(!conDanos.textos.includes(String(numeroZona("techo"))));
  const plantilla = marcas([], true);
  assert.equal(plantilla.rellenas, 0);
  assert.ok(plantilla.textos.includes(String(numeroZona("techo"))));
});
