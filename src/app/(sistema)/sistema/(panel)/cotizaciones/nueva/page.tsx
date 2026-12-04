import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { contextoCotizacion } from "@/lib/sistema/contexto-cotizacion";
import { EditorCotizacion } from "./editor";
export default async function Nueva({
  searchParams,
}: {
  searchParams: Promise<{ visita?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol)) notFound();
  const { visita } = await searchParams;
  let contexto = null;
  if (visita !== undefined) {
    const id = z.uuid().safeParse(visita);
    if (!id.success) notFound();
    const q = await client.rpc("acta_visita_erp", { p_visita: id.data });
    if (q.error)
      return (
        <p role="alert" className="erp-notice">
          No se pudo consultar la visita. No se generó ningún borrador.
        </p>
      );
    contexto = contextoCotizacion(q.data, id.data);
    if (!contexto) notFound();
  }
  return (
    <>
      <p className="erp-label">COMERCIAL</p>
      <h1>Editor de cotización</h1>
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
      <p className="erp-notice">
        {contexto
          ? "Borrador vinculado a la visita real, sin persistencia de líneas. No sustituye ni modifica el presupuesto registrado. El PDF lleva la marca de prueba hasta integrar el nuevo esquema."
          : "Modo de desarrollo: usa datos ficticios. No guarda, envía, aprueba ni convierte cotizaciones."}{" "}
        Los importes son estimaciones.
      </p>
      <EditorCotizacion key={contexto?.visita ?? "libre"} contexto={contexto} />
    </>
  );
}
