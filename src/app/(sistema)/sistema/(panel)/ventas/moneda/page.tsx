import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { MonedaBorrador } from "./borrador";
export default async function MonedaPage() {
  const { profile } = await requireAccess();
  if (!["admin", "caja", "vendedor"].includes(profile.rol)) notFound();
  return (
    <>
      <p className="erp-label">FINANZAS</p>
      <h1>Ventas y cobros en PEN / USD</h1>
      <Link className="underline" href="/sistema/ventas">
        Volver a ventas
      </Link>
      <p className="erp-notice">
        Laboratorio local. Tipos de cambio ficticios ingresados manualmente; no
        son cotizaciones oficiales. No registra ventas ni cobros, no cambia
        caja, CxC, facturación o cotizaciones reales.
      </p>
      <MonedaBorrador />
    </>
  );
}
