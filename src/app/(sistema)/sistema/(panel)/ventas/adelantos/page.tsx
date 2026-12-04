import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { AdelantosBorrador } from "./borrador";
export default async function Adelantos() {
  const { profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol)) notFound();
  return (
    <>
      <p className="erp-label">FINANZAS</p>
      <h1>Adelantos de taller</h1>
      <Link className="underline" href="/sistema/ventas">
        Volver a ventas
      </Link>
      <p className="erp-notice">
        Laboratorio de prueba con una cotización aprobada ficticia. No registra
        cobros, emite recibos ni modifica caja, ventas, visitas o saldos reales.
        Los datos desaparecen al salir.
      </p>
      <AdelantosBorrador />
    </>
  );
}
