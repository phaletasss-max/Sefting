"use server";

import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { accesoAccion } from "@/lib/sistema/acceso-accion";
import { registrarDenegado } from "@/lib/sistema/permisos";

const id = z.uuid();
const texto = z.string().trim();

const proveedor = z.object({
  id,
  nombre: texto.min(2).max(120),
  ruc: texto.regex(/^(?:\d{11})?$/),
  contacto: texto.max(120),
});

export async function crearProveedor(_prev: { error: string }, form: FormData) {
  const { client } = await accesoAccion("proveedor.gestionar");
  const datos = proveedor.safeParse(Object.fromEntries(form));
  if (!datos.success)
    return {
      error:
        "Revisa los datos del proveedor. Si ingresas un RUC, escribe sus 11 dígitos.",
    };
  const { error } = await client.rpc("crear_proveedor_erp", {
    p_id: datos.data.id,
    p_nombre: datos.data.nombre,
    p_ruc: datos.data.ruc,
    p_contacto: datos.data.contacto,
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error:
        error.code === "23505"
          ? "Ya hay un proveedor registrado con ese RUC."
          : "No se pudo guardar el proveedor.",
    };
  redirect(`/sistema/compras?proveedor=${datos.data.id}#nueva-orden`);
}

const opcion = z.object({
  producto_id: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  almacen: z.string(),
});

export async function buscarProductosCompra(
  _prev: { error: string; opciones: z.infer<typeof opcion>[] },
  form: FormData,
) {
  const { client } = await accesoAccion("compra.registrar");
  const consulta = texto.min(1).max(80).safeParse(form.get("q"));
  if (!consulta.success)
    return { error: "Escribe el nombre o código del producto.", opciones: [] };
  const { data, error } = await client.rpc("buscar_stock_erp", {
    p_termino: consulta.data,
  });
  const opciones = z.array(opcion).safeParse(data);
  if (error || !opciones.success)
    return { error: "No se pudieron consultar los productos.", opciones: [] };
  return {
    error: opciones.data.length ? "" : "No se encontraron productos.",
    opciones: opciones.data,
  };
}

const positivo = (patron: RegExp) =>
  texto.regex(patron).refine((valor) => Number(valor) > 0);
const linea = z.object({
  producto: z.string().min(1).max(250),
  almacen: z.string().min(1).max(250),
  cantidad: positivo(/^\d{1,5}(\.\d{1,3})?$/),
  costo: positivo(/^\d{1,8}(\.\d{1,2})?$/),
});

function lineasDelFormulario(form: FormData) {
  const almacenes = form.getAll("almacen");
  const cantidades = form.getAll("cantidad");
  const costos = form.getAll("costo");
  return z
    .array(linea)
    .min(1)
    .max(20)
    .safeParse(
      form.getAll("producto").map((producto, i) => ({
        producto,
        almacen: almacenes[i],
        cantidad: cantidades[i],
        costo: costos[i],
      })),
    );
}

export async function crearCompra(_prev: { error: string }, form: FormData) {
  const { client } = await accesoAccion("compra.registrar");
  const solicitud = id.safeParse(form.get("id"));
  const proveedorId = id.safeParse(form.get("proveedor"));
  const lineas = lineasDelFormulario(form);
  if (!solicitud.success || !proveedorId.success || !lineas.success)
    return {
      error:
        "Selecciona un proveedor y revisa los importes y las cantidades de cada línea.",
    };
  const { error } = await client.rpc("crear_compra_erp", {
    p_id: solicitud.data,
    p_proveedor: proveedorId.data,
    p_lineas: lineas.data,
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error:
        "No se pudo guardar la orden. Revisa el producto, el almacén y los importes de cada línea.",
    };
  redirect(`/sistema/compras/${solicitud.data}`);
}

export async function recibirCompra(_prev: { error: string }, form: FormData) {
  const { client, profile } = await accesoAccion("compra.recibir");
  const datos = z
    .object({
      id,
      referencia: texto.max(100),
      vence: z.union([z.iso.date(), z.literal("")]),
      fecha: z.union([z.iso.date(), z.literal("")]).default(""),
      motivo: texto.max(240).default(""),
    })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return { error: "Revisa la referencia y la fecha de vencimiento." };
  // Con fecha de recepción anterior a hoy, el kardex recalcula los costos posteriores (PT-01.5).
  const { error } = datos.data.fecha
    ? await client.rpc("recibir_compra_con_fecha_erp", {
        p_compra: datos.data.id,
        p_referencia: datos.data.referencia,
        p_vence: datos.data.vence || null,
        p_fecha: datos.data.fecha,
        p_motivo: datos.data.motivo,
      })
    : await client.rpc("recibir_compra_erp", {
        p_compra: datos.data.id,
        p_referencia: datos.data.referencia,
        p_vence: datos.data.vence || null,
      });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error:
        error.code === "23505"
          ? "Esa referencia ya se registró para este proveedor."
          : error.code === "22023"
            ? `${error.message}.`
            : "No se pudo recibir la orden. Revisa los productos y los almacenes.",
    };
  // Almacén recibe sin ver la orden con costos: vuelve a su lista (PT-31.1).
  redirect(
    ["admin", "caja"].includes(profile.rol)
      ? `/sistema/compras/${datos.data.id}?recibida=1`
      : "/sistema/compras?recibida=1",
  );
}

export async function pagarCompra(_prev: { error: string }, form: FormData) {
  const { client, profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol)) notFound();
  const datos = z
    .object({
      id,
      compra: id,
      importe: positivo(/^\d{1,12}(\.\d{1,2})?$/),
      medio: z.enum(["efectivo", "transferencia", "tarjeta", "billetera"]),
      referencia: texto.max(100),
    })
    .safeParse(Object.fromEntries(form));
  if (!datos.success) return { error: "Revisa el importe y el medio de pago." };
  const { error } = await client.rpc("pagar_compra_erp", {
    p_id: datos.data.id,
    p_compra: datos.data.compra,
    p_importe: datos.data.importe,
    p_medio: datos.data.medio,
    p_referencia: datos.data.referencia,
  });
  if (error)
    return {
      error:
        error.code === "22023"
          ? "Verifica el saldo pendiente y, si pagas en efectivo desde un turno, el saldo de caja."
          : "No se pudo confirmar el pago. Puedes reintentar con este formulario.",
    };
  redirect(`/sistema/compras/${datos.data.compra}?pago=${datos.data.id}#pagos`);
}

export async function editarCompra(_prev: { error: string }, form: FormData) {
  const { client } = await accesoAccion("compra.registrar");
  const compra = id.safeParse(form.get("id"));
  const lineas = lineasDelFormulario(form);
  if (!compra.success || !lineas.success)
    return { error: "Revisa los importes y las cantidades de cada línea." };
  const { error } = await client.rpc("editar_compra_erp", {
    p_compra: compra.data,
    p_lineas: lineas.data,
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error:
        error.code === "22023"
          ? `${error.message}.`
          : "No se pudo corregir la orden.",
    };
  redirect(`/sistema/compras/${compra.data}?corregida=1`);
}

export async function anularCompra(_prev: { error: string }, form: FormData) {
  const { client } = await accesoAccion("compra.anular");
  const datos = z
    .object({ id, motivo: texto.min(3).max(240) })
    .safeParse(Object.fromEntries(form));
  if (!datos.success) return { error: "Escribe el motivo de la anulación." };
  const { error } = await client.rpc("anular_compra_erp", {
    p_compra: datos.data.id,
    p_motivo: datos.data.motivo,
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error:
        error.code === "22023"
          ? `${error.message}.`
          : "No se pudo anular la orden.",
    };
  redirect(`/sistema/compras/${datos.data.id}`);
}
