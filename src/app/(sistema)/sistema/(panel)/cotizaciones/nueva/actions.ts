"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import {
  formularioCotizacion,
  formularioEdicionCotizacion,
  leerLineasCotizacion,
  puedeGestionarCotizaciones,
  type EstadoBorradorCotizacion,
  type ResultadoClientesCotizacion,
} from "@/lib/sistema/cotizaciones";
import {
  opcionesCatalogo,
  type ResultadoCatalogo,
} from "@/lib/sistema/cotizaciones-catalogo";
import { normalizarDocumentoCliente } from "@/lib/sistema/documentos-cliente";
import {
  lineasPrevisualizables,
  previsualizacionNoDisponible,
  resultadoPrevisualizacion,
  type PrevisualizacionCotizacion,
} from "@/lib/sistema/previsualizacion-cotizacion";

const terminoBusqueda = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[^%_\\]+$/);

const avisoTermino = "Escribe entre 2 y 80 caracteres sin comodines.";

export async function previsualizarCotizacion(
  lineas: unknown,
): Promise<PrevisualizacionCotizacion> {
  const { client, profile } = await requireAccess();
  if (!puedeGestionarCotizaciones(profile.rol)) notFound();

  const entrada = lineasPrevisualizables.safeParse(lineas);
  if (!entrada.success)
    return {
      lineas: [],
      totales: null,
      error: "Revisa la cantidad, el precio y el descuento de cada línea.",
    };
  if (entrada.data.every((linea) => linea === null))
    return { lineas: entrada.data, totales: null, error: null };

  const { data, error } = await client.rpc("previsualizar_cotizacion_erp", {
    p_lineas: entrada.data,
  });
  if (error?.code === "22023" || error?.code === "42501")
    return { ...previsualizacionNoDisponible, error: error.message };
  if (error) return previsualizacionNoDisponible;
  const resultado = resultadoPrevisualizacion.safeParse(data);
  return resultado.success &&
    resultado.data.lineas.length === entrada.data.length
    ? resultado.data
    : previsualizacionNoDisponible;
}

export async function guardarCotizacion(
  _previo: EstadoBorradorCotizacion,
  form: FormData,
): Promise<EstadoBorradorCotizacion> {
  const { client, profile } = await requireAccess();
  if (!puedeGestionarCotizaciones(profile.rol)) notFound();

  function texto(campo: string) {
    const valor = form.get(campo);
    return typeof valor === "string" ? valor : "";
  }
  const solicitud = texto("id");
  const edicion = texto("edicion");
  const adicional=texto("adicional_orden");
  const clienteId = texto("cliente");
  const lineas = leerLineasCotizacion(form.get("lineas"));
  const valores = {
    solicitud: z.uuid().safeParse(solicitud).data ?? null,
    cliente: clienteId
      ? { id: clienteId, nombre: texto("cliente_elegido").slice(0, 120) }
      : null,
    clienteLibre: texto("cliente_libre"),
    vigencia: texto("vigencia"),
    condiciones: texto("condiciones"),
    garantia: texto("garantia"),
    lineas,
  };
  const fallo = (error: string) => ({ error, valores });
  const contenido = {
    vigencia: valores.vigencia,
    condiciones: valores.condiciones,
    garantia: valores.garantia,
    lineas,
  };
  const datos = edicion
    ? formularioEdicionCotizacion.safeParse({
        id: edicion,
        solicitud,
        revision: texto("revision"),
        ...contenido,
      })
    : formularioCotizacion.safeParse({
        id: solicitud,
        visita: texto("visita"),
        cliente: clienteId,
        cliente_libre: valores.clienteLibre,
        ...contenido,
      });
  if (!datos.success) {
    const [problema] = datos.error.issues;
    const indice = problema.path[1];
    const prefijo =
      problema.path[0] === "lineas" && typeof indice === "number"
        ? `Revisa la línea ${indice + 1}. `
        : "";
    return fallo(prefijo + problema.message);
  }

  const d = datos.data;
  const cambios = {
    p_vigencia: d.vigencia,
    p_condiciones: d.condiciones,
    p_garantia: d.garantia,
    p_lineas: d.lineas,
  };
  const adicionalId=z.uuid().safeParse(adicional);
  if(adicional&&(!adicionalId.success||edicion))return fallo("Orden adicional inválida.");
  const { data, error } =
    adicionalId.success ? await client.rpc("guardar_adicional_ot_erp",{p_id:d.id,p_orden:adicionalId.data,...cambios}) :
    "solicitud" in d
      ? await client.rpc("guardar_borrador", {
          p_id: d.id,
          p_solicitud: d.solicitud,
          p_revision: d.revision,
          ...cambios,
        })
      : await client.rpc("crear_cotizacion", {
          p_id: d.id,
          p_visita: d.visita,
          p_cliente: d.cliente,
          p_cliente_libre: d.cliente_libre || null,
          ...cambios,
        });
  if (error?.code === "22023" || error?.code === "42501")
    return fallo(error.message);
  const guardada = z.uuid().safeParse(data);
  if (error || !guardada.success)
    return fallo("No se pudo guardar la cotización. Vuelve a intentar.");

  revalidatePath("/sistema/cotizaciones");
  const visita = z.uuid().safeParse(texto("visita")).data;
  if (visita) revalidatePath(`/sistema/taller/visita/${visita}`);
  if ("solicitud" in d) revalidatePath(`/sistema/cotizaciones/${d.id}`);
  if(adicionalId.success)redirect(`/sistema/taller/adicionales/${adicionalId.data}`);
  redirect(`/sistema/cotizaciones/${guardada.data}`);
}

export async function buscarClientesCotizacion(
  _previo: ResultadoClientesCotizacion,
  form: FormData,
): Promise<ResultadoClientesCotizacion> {
  const { client, profile } = await requireAccess();
  if (!puedeGestionarCotizaciones(profile.rol)) notFound();
  const termino = terminoBusqueda.safeParse(form.get("cliente_termino"));
  if (!termino.success) return { clientes: [], aviso: avisoTermino };

  const documento = normalizarDocumentoCliente(termino.data);
  let consulta = client
    .from("clientes")
    .select("id,nombre,documento")
    .eq("activo", true);
  consulta = documento
    ? consulta.eq("documento_normalizado", documento)
    : consulta.ilike("nombre", `%${termino.data}%`);
  const { data, error } = await consulta.order("nombre").order("id").limit(20);
  if (error)
    return { clientes: [], aviso: "No se pudo buscar a los clientes." };
  return {
    clientes: data,
    aviso: data.length ? "" : "No se encontraron clientes activos.",
  };
}

export async function buscarCatalogoCotizacion(
  _previo: ResultadoCatalogo,
  form: FormData,
): Promise<ResultadoCatalogo> {
  const { client, profile } = await requireAccess();
  if (!puedeGestionarCotizaciones(profile.rol)) notFound();
  const consulta = z
    .object({
      termino: terminoBusqueda,
      tipo: z.enum(["almacenable", "servicio"]),
    })
    .safeParse(Object.fromEntries(form));
  if (!consulta.success)
    return {
      opciones: [],
      aviso: avisoTermino,
      stockDisponible: false,
    };
  const { termino, tipo } = consulta.data;
  const catalogo = await client.rpc("listar_productos_erp", {
    p_tipo: tipo,
    p_termino: termino,
    p_limite: 30,
    p_desde: 0,
  });
  // PT-04.3: por almacén, el disponible (físico − reservado) de los artículos encontrados.
  const ids = z
    .array(z.object({ id: z.string() }))
    .catch([])
    .parse(catalogo.data)
    .map((x) => x.id);
  const stock =
    tipo === "almacenable" && !catalogo.error && ids.length
      ? await client.rpc("stock_disponible_erp", { p_productos: ids })
      : { data: [], error: null };
  const saldos = Array.isArray(stock.data)
    ? (stock.data as Record<string, unknown>[]).map((s) => ({
        producto_id: s.producto_id,
        almacen: s.almacen_nombre ?? s.almacen,
        existencia: Number(s.disponible),
        fisico: Number(s.fisico),
        reservado: Number(s.reservado),
      }))
    : [];
  if (catalogo.error)
    return {
      opciones: [],
      aviso: "No se pudo consultar el catálogo.",
      stockDisponible: false,
    };
  const opciones = opcionesCatalogo(catalogo.data, saldos);
  return {
    opciones,
    aviso: opciones.length
      ? stock.error
        ? "El catálogo está disponible. No se pudo consultar el stock."
        : ""
      : "Sin artículos activos para esta búsqueda.",
    stockDisponible: tipo === "almacenable" && !stock.error,
  };
}
