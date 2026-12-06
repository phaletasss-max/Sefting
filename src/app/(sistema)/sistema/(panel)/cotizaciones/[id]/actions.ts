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
