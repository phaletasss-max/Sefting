import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { BancosBorrador } from "./borrador";
export default async function Bancos() {
  const { profile } = await requireAccess();
  if (profile.rol !== "admin") notFound();
  return (
    <>
      <p className="erp-label">FINANZAS</p>
      <h1>Cuentas bancarias y conciliación</h1>
      <Link href="/sistema/caja" className="underline">
        Volver a caja
      </Link>
      <p className="erp-notice">
        Laboratorio administrativo con datos ficticios. No conecta con bancos,
        no modifica caja, no registra cobros ni pagos reales. No introduzcas
        cuentas o referencias reales. Los datos se pierden al salir.
      </p>
      <BancosBorrador />
    </>
  );
}
