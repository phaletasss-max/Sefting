export function normalizarDocumentoCliente(value: string) {
  const texto = value.trim().toUpperCase();
  const prefijo = /^(D\.?N\.?I\.?|R\.?U\.?C\.?)[\s:#-]*/.exec(texto);
  const numero = prefijo ? texto.slice(prefijo[0].length) : texto;
  if (!/^\d[\d\s.-]*$/.test(numero)) return null;
  const digitos = numero.replace(/[\s.-]/g, "");
  if (prefijo) {
    const longitud = prefijo[1].startsWith("D") ? 8 : 11;
    return digitos.length === longitud ? digitos : null;
  }
  return [8, 11].includes(digitos.length) ? digitos : null;
}
