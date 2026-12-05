import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  modoEdicionCotizacion,
  puedeGestionarCotizaciones,
  textosEdicionCotizacion,
  type LineaBorrador,
} from "@/lib/sistema/cotizaciones";
import { diasTaller } from "@/lib/sistema/seguimiento-taller";
import { EditorCotizacion } from "../../nueva/editor";

type LineaGuardada = Omit<
  LineaBorrador,
  "cantidad" | "precio" | "descuento"
> & {
  cantidad: number;
  precio_unitario: number;
  descuento: number;
};

export default async function EditarCotizacion({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !puedeGestionarCotizaciones(profile.rol)) notFound();

  const { error: errorVigencia } = await client.rpc("vencer_cotizaciones", {
    p_id: id.data,
  });
  if (errorVigencia)
    return (
      <p role="alert" className="erp-notice">
        No se pudo actualizar la vigencia. Vuelve a intentar.
      </p>
    );

  const { data: c, error } = await client
    .from("resumen_cotizaciones_erp")
    .select(
      "codigo,version,revision,origen,visita_id,vence,estado,reemplazada_por,presupuesto_global,cliente,placa,condiciones,garantia,lineas",
    )
    .eq("id", id.data)
    .maybeSingle();
  if (error)
    return (
      <p role="alert" className="erp-notice">
        No se pudo consultar la cotización. Vuelve a intentar.
      </p>
    );
  if (!c) notFound();

  const detalle = `/sistema/cotizaciones/${id.data}`;
  const modo = modoEdicionCotizacion(c);
  if (!modo) redirect(detalle);
  const restantes = diasTaller(
    new Date().toISOString(),
    c.vence + "T23:59:59-05:00",
  );
  const vigencia = modo === "borrador" && restantes ? String(restantes) : "7";
  const lineas: LineaGuardada[] = c.lineas;

  return (
    <>
      <Link href={detalle} className="underline">
        Volver a la cotización
      </Link>
      <h1>
        {textosEdicionCotizacion[modo].titulo} {c.codigo}
      </h1>
      {modo !== "borrador" && (
        <p className="erp-muted">
          El borrador se guardará como versión {c.version + 1}.
        </p>
      )}
      <EditorCotizacion
        key={id.data}
        solicitud={randomUUID()}
        edicion={{
          id: id.data,
          revision: c.revision,
          modo,
          origen: c.origen,
          visita: c.visita_id,
          cliente: c.cliente,
          placa: c.placa,
          vigencia,
          condiciones: c.condiciones,
          garantia: c.garantia,
          lineas: lineas.map((linea) => ({
            producto_id: linea.producto_id,
            tipo: linea.tipo,
            descripcion: linea.descripcion,
            unidad: linea.unidad,
            cantidad: String(linea.cantidad),
            precio: String(linea.precio_unitario),
            descuento: String(linea.descuento),
            afectacion: linea.afectacion,
          })),
        }}
      />
    </>
  );
}
