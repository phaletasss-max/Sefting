/**
 * Búsqueda en listados (PT-14.6): cada palabra debe aparecer en la columna `busqueda` de la
 * vista, que ya está en minúsculas y sin tildes (`privado.texto_listado`).
 */
export function palabrasBusqueda(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[%_\\,()"*]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6);
}

/** Un DNI o RUC escrito con puntos o guiones se busca solo por sus dígitos. */
export function textoCliente(texto: string) {
  const digitos = texto.replace(/[\s.-]/g, "");
  return /^(\d{8}|\d{11})$/.test(digitos) ? digitos : texto;
}

/** Aplica la búsqueda a una consulta de supabase-js y la devuelve con su mismo tipo. */
export function aplicarBusqueda<T>(consulta: T, texto: string): T {
  type Buscable = { ilike: (columna: string, patron: string) => Buscable };
  let q = consulta as unknown as Buscable;
  for (const palabra of palabrasBusqueda(texto))
    q = q.ilike("busqueda", `%${palabra}%`);
  return q as unknown as T;
}
