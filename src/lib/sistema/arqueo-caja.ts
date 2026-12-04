/** Conteo de efectivo en céntimos, sin operaciones de coma flotante. */
export const denominaciones = [
  20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10,
] as const;
export type Conteo = Partial<Record<(typeof denominaciones)[number], string>>;
export const maxCajaCentimos = 999999999999;
export function calcularArqueo(conteo: Conteo, esperado: number) {
  if (!Number.isSafeInteger(esperado)) return null;
  let contado = 0;
  for (const d of denominaciones) {
    const v = conteo[d] ?? "";
    if (v !== "" && !/^\d{1,8}$/.test(v)) return null;
    contado += d * Number(v || "0");
  }
  if (!Number.isSafeInteger(contado) || contado > maxCajaCentimos) return null;
  return { contado, esperado, diferencia: contado - esperado };
}
export function validarArqueo(
  conteo: Conteo,
  esperado: number,
  motivo: string,
) {
  const r = calcularArqueo(conteo, esperado);
  if (!r)
    return {
      ok: false as const,
      error: "Revisa las cantidades enteras y el límite de efectivo.",
    };
  if (
    r.diferencia !== 0 &&
    (motivo.trim().length < 3 || motivo.trim().length > 240)
  )
    return {
      ok: false as const,
      error: "Explica la diferencia en 3 a 240 caracteres.",
    };
  return { ok: true as const, ...r };
}
export function etiquetaDiferencia(d: number) {
  return d < 0 ? "Faltante" : d > 0 ? "Sobrante" : "Cuadrado";
}
