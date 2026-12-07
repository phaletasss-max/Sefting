"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  formularioTransicionCotizacion,
  puedeGestionarCotizaciones,
  type EstadoTransicionCotizacion,
} from "@/lib/sistema/cotizaciones";

export async function registrarTransicionCotizacion(
  _previo: EstadoTransicionCotizacion,
  form: FormData,
): Promise<EstadoTransicionCotizacion> {
  const { client, profile } = await requireAccess();
  if (!puedeGestionarCotizaciones(profile.rol)) notFound();
  const datos = formularioTransicionCotizacion.safeParse(
    Object.fromEntries(form),
  );
  function texto(campo: string) {
    const valor = form.get(campo);
    return typeof valor === "string" ? valor : "";
  }
  const fallo = (error: string) => ({
    error,
    valores: {
      nombre: texto("nombre"),
      medio: texto("medio"),
      motivo: texto("motivo"),
    },
  });
  if (!datos.success) return fallo(datos.error.issues[0].message);

  const d = datos.data;
  const { error } = await (() => {
    switch (d.accion) {
      case "enviar":
        return client.rpc("enviar_cotizacion", { p_id: d.id });
      case "aprobar":
        return client.rpc("aprobar_cotizacion", {
          p_id: d.id,
          p_nombre: d.nombre,
          p_medio: d.medio,
        });
      case "rechazar":
        return client.rpc("rechazar_cotizacion", {
          p_id: d.id,
          p_motivo: d.motivo,
        });
    }
  })();
  if (error?.code === "22023" || error?.code === "42501")
    return fallo(error.message);
  if (error) return fallo("No se pudo registrar el cambio. Vuelve a intentar.");

  const detalle = `/sistema/cotizaciones/${d.id}`;
  revalidatePath("/sistema/cotizaciones");
  revalidatePath(detalle);
  const visita = z.uuid().safeParse(form.get("visita")).data;
  if (visita) revalidatePath(`/sistema/taller/visita/${visita}`);
  redirect(detalle);
}

export async function convertirCotizacionAVenta(
  _previo: { error: string },
  form: FormData,
): Promise<{ error: string }> {
  const { client, profile } = await requireAccess();
  if (!puedeGestionarCotizaciones(profile.rol)) notFound();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Cotización inválida." };

  const { data: ventaId, error } = await client.rpc("convertir_cotizacion", {
    p_id: id.data,
  });
  if (error?.code === "22023" || error?.code === "42501")
    return { error: error.message };
  if (error || typeof ventaId !== "string")
    return {
      error: "No se pudo convertir la cotización a venta. Vuelve a intentar.",
    };

  const detalle = `/sistema/cotizaciones/${id.data}`;
  revalidatePath("/sistema/cotizaciones");
  revalidatePath(detalle);
  revalidatePath("/sistema/ventas");
  const visita = z.uuid().safeParse(form.get("visita")).data;
  if (visita) revalidatePath(`/sistema/taller/visita/${visita}`);
  redirect(`/sistema/ventas/${ventaId}`);
}

export type EstadoReserva = {
  error: string;
  ok: string;
  motivo: string;
  intento: number;
};

/** Libera a mano una reserva activa, con motivo (PT-04.1). */
export async function liberarReserva(
  previo: EstadoReserva,
  form: FormData,
): Promise<EstadoReserva> {
  const { client, profile } = await requireAccess();
  if (!puedeGestionarCotizaciones(profile.rol)) notFound();
  const motivo = String(form.get("motivo") ?? "");
  const fallo = (error: string) => ({
    error,
    ok: "",
    motivo,
    intento: previo.intento + 1,
  });
  const datos = z
    .object({
      reserva: z.uuid(),
      cotizacion: z.uuid(),
      motivo: z.string().trim().min(3).max(240),
    })
    .safeParse({
      reserva: form.get("reserva"),
      cotizacion: form.get("cotizacion"),
      motivo,
    });
  if (!datos.success)
    return fallo(
      "Escribe el motivo para liberar la reserva (3 a 240 caracteres).",
    );
  const { error } = await client.rpc("liberar_reserva_erp", {
    p_reserva: datos.data.reserva,
    p_motivo: datos.data.motivo,
  });
  if (error?.code === "22023" || error?.code === "42501")
    return fallo(error.message);
  if (error) return fallo("No se pudo liberar la reserva. Vuelve a intentar.");
  revalidatePath(`/sistema/cotizaciones/${datos.data.cotizacion}`);
  const visita = z.uuid().safeParse(form.get("visita")).data;
  if (visita) revalidatePath(`/sistema/taller/visita/${visita}`);
  return {
    error: "",
    ok: "Reserva liberada.",
    motivo: "",
    intento: previo.intento + 1,
  };
}

export async function gestionarDescuento(_prev:{error:string},form:FormData){
  const {client,profile}=await requireAccess();
  if(!puedeGestionarCotizaciones(profile.rol))notFound();
  const d=z.object({id:z.uuid(),accion:z.enum(["solicitar","aprobar","rechazar"]),motivo:z.string().trim().min(3).max(240),autorizacion:z.uuid().optional()}).safeParse(Object.fromEntries(form));
  if(!d.success)return {error:"Revisa el motivo y la solicitud."};
  const x=d.data;
  if(x.accion!=="solicitar"&&(profile.rol!=="admin"||!x.autorizacion))return {error:"Solo administración puede resolver la solicitud."};
  const r=x.accion==="solicitar"
    ? await client.rpc("solicitar_descuento_cotizacion",{p_id:x.id,p_motivo:x.motivo})
    : await client.rpc("resolver_descuento_cotizacion",{p_id:x.id,p_autorizacion:x.autorizacion!,p_aprobar:x.accion==="aprobar",p_motivo:x.motivo});
  if(r.error)return {error:r.error.code==="22023"||r.error.code==="42501"?r.error.message:"No se pudo confirmar la autorización. Consulta el detalle."};
  redirect("/sistema/cotizaciones/"+x.id);
}
