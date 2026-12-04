import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { EditorCotizacion } from "./editor";
export default async function Nueva() {
  const { profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol)) notFound();
  return (
    <>
      <p className="erp-label">COMERCIAL</p>
      <h1>Editor de cotización</h1>
      <Link className="underline" href="/sistema/cotizaciones">
        Volver al historial
      </Link>
      <p className="erp-notice">
        Modo de desarrollo: usa datos ficticios. No guarda, envía, aprueba ni
        convierte cotizaciones. Los importes son estimaciones, sujetos a la
        configuración tributaria y al cálculo oficial de la base.
      </p>
      <EditorCotizacion />
    </>
  );
}
