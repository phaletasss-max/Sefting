/**
 * Motivo por el que la clave de servicio no se puede usar, o null si tiene buena forma.
 * Una clave copiada mientras estaba oculta («••••») o con un salto de línea ni siquiera se
 * puede enviar: la petición falla antes de salir del servidor.
 */
export function problemaClave(clave: string | undefined) {
  if (!clave?.trim()) return "falta" as const;
  return /^[\x21-\x7e]+$/.test(clave.trim()) ? null : ("mal_pegada" as const);
}

export const mensajesClave = {
  falta: "Falta la variable SUPABASE_SERVICE_ROLE_KEY en Vercel.",
  mal_pegada:
    "SUPABASE_SERVICE_ROLE_KEY está mal pegada en Vercel: tiene puntos «••••», espacios u otros caracteres que no van en una clave. Seguramente se copió mientras estaba oculta.",
  rechazada:
    "Supabase no acepta la clave SUPABASE_SERVICE_ROLE_KEY que está en Vercel.",
};
export type ProblemaClave = keyof typeof mensajesClave;
