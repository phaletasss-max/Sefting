/** Etiquetas sugeridas; se pueden crear otras. */
export const etiquetasSugeridas = ["frecuente", "flota", "moroso"] as const;

const etiquetaValida = /^[a-z0-9áéíóúüñ][a-z0-9áéíóúüñ -]{1,29}$/;
const correoValido = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/;

/** Lista de etiquetas escrita como texto separado por comas. */
export function leerEtiquetas(texto: string) {
  return [
    ...new Set(
      texto
        .split(",")
        .map((e) => e.trim().replace(/\s+/g, " ").toLowerCase())
        .filter(Boolean),
    ),
  ];
}

/** WhatsApp con prefijo 51 (acepta el celular de 9 dígitos); "" si no hay. */
export function normalizarWhatsapp(valor: string) {
  const digitos = valor.replace(/\D/g, "");
  return /^9\d{8}$/.test(digitos) ? "51" + digitos : digitos;
}

/** Valida los datos de contacto del formulario (la base vuelve a validarlos). */
export function contactoCliente(campos: Record<string, string | undefined>):
  | {
      ok: true;
      datos: {
        whatsapp: string;
        correo: string;
        direccion: string;
        notas: string;
        etiquetas: string[];
      };
    }
  | { ok: false; error: string } {
  const whatsapp = normalizarWhatsapp(campos.whatsapp ?? "");
  if (whatsapp && !/^519\d{8}$/.test(whatsapp))
    return {
      ok: false,
      error:
        "WhatsApp inválido: escribe el celular de 9 dígitos con el prefijo 51.",
    };
  const correo = (campos.correo ?? "").trim().toLowerCase();
  if (correo && (correo.length > 120 || !correoValido.test(correo)))
    return { ok: false, error: "Correo inválido." };
  const direccion = (campos.direccion ?? "").trim();
  if (direccion && (direccion.length < 3 || direccion.length > 200))
    return {
      ok: false,
      error: "La dirección debe tener de 3 a 200 caracteres.",
    };
  const notas = (campos.notas_internas ?? "").trim();
  if (notas.length > 1000)
    return {
      ok: false,
      error: "Las notas internas admiten hasta 1000 caracteres.",
    };
  const etiquetas = leerEtiquetas(campos.etiquetas ?? "");
  if (etiquetas.some((e) => !etiquetaValida.test(e)))
    return {
      ok: false,
      error: "Etiqueta inválida: usa de 2 a 30 letras, números o guiones.",
    };
  if (etiquetas.length > 10)
    return { ok: false, error: "Asigna hasta 10 etiquetas por cliente." };
  return { ok: true, datos: { whatsapp, correo, direccion, notas, etiquetas } };
}
