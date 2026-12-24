/**
 * Elegir un cliente entre todo el directorio (PT-39.2), sin dependencias de Next. Busca en la
 * base por nombre, documento, teléfono o placa; nunca parte de una lista ya cortada.
 */
import { aplicarBusqueda, palabrasBusqueda, textoCliente } from "./busqueda.ts";

export type ClienteElegible = {
  id: string;
  nombre: string;
  documento: string | null;
  telefono: string | null;
};
export type ResultadoClientes =
  | { estado: "corto" | "error" }
  | { estado: "listo"; clientes: ClienteElegible[]; total: number };

export const maximoResultados = 10;

/** Texto listo para buscar, o null si es demasiado corto para servir de filtro. */
export function textoBusquedaCliente(texto: unknown) {
  if (typeof texto !== "string") return null;
  const limpio = textoCliente(texto.trim().slice(0, 80));
  return palabrasBusqueda(limpio).join("").length >= 2 ? limpio : null;
}

type Respuesta = {
  data: unknown[] | null;
  count: number | null;
  error: unknown;
};
type Consulta = {
  eq: (columna: string, valor: unknown) => Consulta;
  order: (columna: string) => Consulta;
  limit: (n: number) => PromiseLike<Respuesta>;
};
type Origen = {
  from: (vista: string) => {
    select: (columnas: string, opciones: { count: "exact" }) => unknown;
  };
};

/** `inactivos` solo se usa para filtrar listados, no para asignar un propietario. */
export async function buscarClientes(
  client: unknown,
  texto: unknown,
  inactivos = false,
): Promise<ResultadoClientes> {
  const buscado = textoBusquedaCliente(texto);
  if (!buscado) return { estado: "corto" };
  let consulta = (client as Origen)
    .from("clientes_busqueda_erp")
    .select("id,nombre,documento,telefono", { count: "exact" }) as Consulta;
  if (!inactivos) consulta = consulta.eq("activo", true);
  const { data, count, error } = await aplicarBusqueda(consulta, buscado)
    .order("nombre")
    .order("id")
    .limit(maximoResultados);
  if (error || !data) return { estado: "error" };
  return {
    estado: "listo",
    clientes: data as ClienteElegible[],
    total: count ?? data.length,
  };
}
