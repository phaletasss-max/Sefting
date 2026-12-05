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
