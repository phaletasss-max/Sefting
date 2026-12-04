/** Contrato de interfaz. No implica persistencia ni autoriza una firma real. */
export const vistasEvidencia = [
  ["frente", "Frente"],
  ["posterior", "Posterior"],
  ["izquierda", "Lado izquierdo"],
  ["derecha", "Lado derecho"],
  ["tablero", "Tablero"],
  ["dano", "Detalle de daño"],
] as const;
export type VistaEvidencia = (typeof vistasEvidencia)[number][0];
export const momentosEvidencia = ["ingreso", "salida"] as const;
export type MomentoEvidencia = (typeof momentosEvidencia)[number];
export const maxFotoBytes = 8 * 1024 * 1024;
export function validarFotoLocal(tipo: string, tamano: number): string | null {
  if (!["image/jpeg", "image/png", "image/webp"].includes(tipo))
    return "Selecciona una imagen JPG, PNG o WebP.";
  if (!Number.isFinite(tamano) || tamano <= 0 || tamano > maxFotoBytes)
    return "La imagen debe pesar entre 1 byte y 8 MB.";
  return null;
}
export function fotosFaltantes(vistas: readonly VistaEvidencia[]) {
  return vistasEvidencia
    .filter(([k]) => k !== "dano" && !vistas.includes(k))
    .map(([k]) => k);
}
export function puntoFirma(
  x: number,
  y: number,
  rect: { left: number; top: number; width: number; height: number },
  ancho: number,
  alto: number,
) {
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    x: Math.max(0, Math.min(ancho, ((x - rect.left) * ancho) / rect.width)),
    y: Math.max(0, Math.min(alto, ((y - rect.top) * alto) / rect.height)),
  };
}
