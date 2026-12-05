import { z } from "zod";

/** Vistas de las fotos de evidencia; las cinco primeras son obligatorias al ingreso. */
export const vistasEvidencia = [
  ["frente", "Frente"],
  ["posterior", "Parte posterior"],
  ["izquierda", "Lado izquierdo"],
  ["derecha", "Lado derecho"],
  ["tablero", "Tablero (km y testigos)"],
  ["dano", "Detalle de daño"],
] as const;
export type VistaEvidencia = (typeof vistasEvidencia)[number][0];
export const vistasPrincipales = vistasEvidencia
  .map(([k]) => k)
  .filter((k): k is Exclude<VistaEvidencia, "dano"> => k !== "dano");
export const etiquetaVista = Object.fromEntries(vistasEvidencia) as Record<
  VistaEvidencia,
  string
>;
export const momentosEvidencia = [
  ["ingreso", "Ingreso"],
  ["avance", "Avance del trabajo"],
  ["salida", "Salida"],
] as const;
export type MomentoEvidencia = (typeof momentosEvidencia)[number][0];
export const etiquetaMomento = Object.fromEntries(momentosEvidencia) as Record<
  MomentoEvidencia,
  string
>;

/** Límites del archivo original; el servidor lo reduce a 1600 px antes de guardarlo. */
export const maxFotoBytes = 8 * 1024 * 1024;
export const maxLadoFoto = 1600;
export const tiposFoto = ["image/jpeg", "image/png", "image/webp"] as const;
export const maxDetallesDano = 8;

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
export const rutaFotoValida = new RegExp(
  `^vehiculo/${uuid}/foto-${uuid}\\.jpg$`,
);
export const rutaFoto = (vehiculo: string, id: string) =>
  `vehiculo/${vehiculo}/foto-${id}.jpg`;
/** Dirección interna que entrega la imagen tras verificar la sesión (nunca pública). */
export const urlEvidencia = (ruta: string) =>
  "/sistema/documento/evidencia?" + new URLSearchParams({ ruta });

/** Comprobación previa en el navegador (el servidor vuelve a validar el contenido real). */
export function validarFotoLocal(tipo: string, tamano: number): string | null {
  if (!(tiposFoto as readonly string[]).includes(tipo))
    return "Selecciona una imagen JPG, PNG o WebP.";
  if (!Number.isFinite(tamano) || tamano <= 0 || tamano > maxFotoBytes)
    return "La imagen debe pesar entre 1 byte y 8 MB.";
  return null;
}

export const fotoFormulario = z.object({
  tipo: z.enum(vistasEvidencia.map(([k]) => k) as [VistaEvidencia]),
  ruta: z.string().regex(rutaFotoValida),
});
export type FotoFormulario = z.infer<typeof fotoFormulario>;

/** Lee el campo oculto «fotos» del formulario de un acta. */
export function fotosDesdeFormulario(
  valor: string | undefined,
  vehiculo: string,
): { ok: true; fotos: FotoFormulario[] } | { ok: false; error: string } {
  let lista: unknown = [];
  try {
    lista = valor ? JSON.parse(valor) : [];
  } catch {
    return { ok: false, error: "Vuelve a tomar las fotos." };
  }
  const r = z.array(fotoFormulario).max(15).safeParse(lista);
  if (!r.success || r.data.some((f) => !f.ruta.includes(`/${vehiculo}/`)))
    return { ok: false, error: "Vuelve a tomar las fotos." };
  const principales = r.data.filter((f) => f.tipo !== "dano");
  if (new Set(principales.map((f) => f.tipo)).size !== principales.length)
    return { ok: false, error: "Hay dos fotos para la misma vista." };
  if (r.data.length - principales.length > maxDetallesDano)
    return {
      ok: false,
      error: `Registra hasta ${maxDetallesDano} fotos de detalle de daño.`,
    };
  return { ok: true, fotos: r.data };
}

export function fotosFaltantes(fotos: readonly { tipo: string }[]) {
  return vistasPrincipales.filter((k) => !fotos.some((f) => f.tipo === k));
}

/** Mensaje con las vistas obligatorias que faltan, o null si están las cinco. */
export function avisoFotosFaltantes(fotos: readonly { tipo: string }[]) {
  const faltan = fotosFaltantes(fotos);
  return faltan.length
    ? "Faltan fotos obligatorias: " +
        faltan.map((k) => etiquetaVista[k].toLowerCase()).join(", ") +
        "."
    : null;
}

/** Firma en pantalla (PT-16.3): PNG pequeño dibujado en el lienzo. */
export const maxFirmaBytes = 512 * 1024;
export const lienzoFirma = { ancho: 600, alto: 200 } as const;
export const firmantes = [
  ["cliente", "Cliente"],
  ["taller", "Personal del taller"],
] as const;
export type Firmante = (typeof firmantes)[number][0];
export const rutaFirmaValida = new RegExp(
  `^vehiculo/${uuid}/firma-${uuid}\\.png$`,
);
export const rutaFirma = (vehiculo: string, id: string) =>
  `vehiculo/${vehiculo}/firma-${id}.png`;

/** Firmas dibujadas que llegan en el formulario como data URL PNG (campos firma_<firmante>). */
export function firmasDibujadas(
  valores: Record<string, string | undefined>,
):
  | { ok: true; firmas: { firmante: Firmante; png: Uint8Array }[] }
  | { ok: false; error: string } {
  const firmas: { firmante: Firmante; png: Uint8Array }[] = [];
  for (const [firmante, etiqueta] of firmantes) {
    const valor = valores[`firma_${firmante}`] ?? "";
    if (!valor) continue;
    const m = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(valor);
    let png: Uint8Array | null = null;
    try {
      png = m ? Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)) : null;
    } catch {
      png = null;
    }
    if (!png || png.byteLength === 0 || png.byteLength > maxFirmaBytes)
      return {
        ok: false,
        error: `Vuelve a dibujar la firma: ${etiqueta.toLowerCase()}.`,
      };
    firmas.push({ firmante, png });
  }
  return { ok: true, firmas };
}

/** Punto del puntero dentro del lienzo, escalado al tamaño interno y sin salir de él. */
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
