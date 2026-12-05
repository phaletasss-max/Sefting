import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { contextoCotizacion } from "@/lib/sistema/contexto-cotizacion";
import { puedeGestionarCotizaciones } from "@/lib/sistema/cotizaciones";
import { vigenciaCotizacion } from "@/lib/sistema/parametros";
import { EditorCotizacion } from "./editor";
export default async function Nueva({
  searchParams,
}: {
  searchParams: Promise<{ visita?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!puedeGestionarCotizaciones(profile.rol)) notFound();
  const { visita } = await searchParams;
  let contexto = null;
  if (visita !== undefined) {
    const id = z.uuid().safeParse(visita);
    if (!id.success) notFound();
    const q = await client.rpc("acta_visita_erp", { p_visita: id.data });
    if (q.error)
      return (
        <p role="alert" className="erp-notice">
          No se pudo consultar la visita. Vuelve a intentar.
        </p>
      );
    contexto = contextoCotizacion(q.data, id.data);
    if (!contexto) notFound();
  }
  return (
    <>
      <p className="erp-label">COMERCIAL</p>
      <h1>{contexto ? "Nueva cotización de taller" : "Nueva cotización"}</h1>
      <Link
        className="underline"
        href={
          contexto
            ? "/sistema/taller/visita/" + contexto.visita
            : "/sistema/cotizaciones"
        }
      >
        {contexto ? "Volver a la visita" : "Volver al historial"}
      </Link>
      <EditorCotizacion
        key={contexto?.visita ?? "mostrador"}
        contexto={contexto}
        solicitud={randomUUID()}
        vigenciaPorDefecto={await vigenciaCotizacion(client)}
      />
    </>
  );
}
