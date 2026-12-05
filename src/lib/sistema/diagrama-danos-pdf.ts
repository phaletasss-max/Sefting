import { rgb, type PDFFont, type PDFPage } from "pdf-lib";
import {
  marcasLaterales,
  perfilVehiculo,
  vistasLaterales,
  zonasDano,
  type DanoVehiculo,
} from "./danos-vehiculo.ts";

const vino = rgb(0.49, 0.07, 0.16),
  gris = rgb(0.4, 0.4, 0.4),
  fondo = rgb(0.95, 0.95, 0.96),
  blanco = rgb(1, 1, 1);

/** Medidas del diagrama compacto: vista superior a la izquierda y los dos laterales apilados. */
export const altoDiagramaDanos = 76;
export const anchoDiagramaDanos = 176;

/** Número de la zona en el diagrama (el mismo de la pantalla y del acta detallada). */
export const numeroZona = (zona: DanoVehiculo["zona"]) =>
  zonasDano.findIndex(([k]) => k === zona) + 1;

/**
 * Dibuja la silueta del vehículo (vista superior y los dos laterales) con las zonas marcadas,
 * en un bloque de anchoDiagramaDanos × altoDiagramaDanos con su esquina superior izquierda
 * en (x, arriba). Las zonas con daño van rellenas y numeradas; con «vacio» (plantilla) se
 * dibujan todas en blanco para marcarlas a mano.
 */
export function dibujarDiagramaDanos(
  pagina: PDFPage,
  fuente: PDFFont,
  x: number,
  arriba: number,
  danos: readonly DanoVehiculo[],
  vacio = false,
) {
  const marca = (cx: number, cy: number, zona: DanoVehiculo["zona"]) => {
    const n = danos.filter((d) => d.zona === zona).length;
    if (!n && !vacio) return;
    const id = String(numeroZona(zona));
    pagina.drawCircle({
      x: cx,
      y: cy,
      size: 4.6,
      borderColor: vino,
      borderWidth: 0.7,
      color: n ? vino : blanco,
    });
    pagina.drawText(id, {
      x: cx - fuente.widthOfTextAtSize(id, 5.4) / 2,
      y: cy - 1.9,
      size: 5.4,
      font: fuente,
      color: n ? blanco : vino,
    });
  };
  const etiqueta = (texto: string, tx: number, ty: number) =>
    pagina.drawText(texto, {
      x: tx,
      y: ty,
      size: 6,
      font: fuente,
      color: gris,
    });

  // Vista superior: 46 × 66 puntos, el frente arriba.
  const ta = 46,
    tl = 66;
  const px = (n: number) => x + (ta * n) / 100,
    py = (n: number) => arriba - (tl * n) / 100;
  pagina.drawRectangle({
    x: px(22),
    y: py(98),
    width: ta * 0.56,
    height: tl * 0.96,
    borderColor: gris,
    borderWidth: 0.8,
    color: fondo,
  });
  for (const [xx, yy] of [
    [14, 15],
    [80, 15],
    [14, 71],
    [80, 71],
  ])
    pagina.drawRectangle({
      x: px(xx),
      y: py(yy + 15),
      width: ta * 0.06,
      height: tl * 0.15,
      color: gris,
    });
  for (const yy of [27, 37, 67, 77])
    pagina.drawLine({
      start: { x: px(30), y: py(yy) },
      end: { x: px(70), y: py(yy) },
      thickness: 0.6,
      color: gris,
    });
  for (const [k, , zx, zy] of zonasDano) marca(px(zx), py(zy), k);
  etiqueta("Superior", x + 6, arriba - tl - 8);

  // Laterales apilados: el frente queda a la izquierda en ambos dibujos.
  const lx = x + ta + 14,
    la = anchoDiagramaDanos - ta - 14,
    lh = 26;
  vistasLaterales.forEach((vista, i) => {
    const top = arriba - i * (altoDiagramaDanos / 2);
    etiqueta(vista.nombre, lx, top - 6);
    const sx = (n: number) => lx + (la * n) / 100,
      sy = (n: number) => top - 9 - (lh * n) / 100;
    perfilVehiculo.slice(1).forEach(([xx, yy], j) => {
      const [ax, ay] = perfilVehiculo[j];
      pagina.drawLine({
        start: { x: sx(ax), y: sy(ay) },
        end: { x: sx(xx), y: sy(yy) },
        thickness: 0.7,
        color: gris,
      });
    });
    for (const xx of [22, 80])
      pagina.drawCircle({
        x: sx(xx),
        y: sy(76),
        size: 4,
        borderColor: gris,
        borderWidth: 0.6,
        color: fondo,
      });
    vista.zonas.forEach((zona, j) => {
      const [xx, yy] = marcasLaterales[j];
      marca(sx(xx), sy(yy), zona);
    });
  });
  return altoDiagramaDanos;
}
