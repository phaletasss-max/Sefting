import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { MediosPrueba } from "./prueba";
export default async function Page() {
  const { profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol)) notFound();
  return (
    <>
      <h1>Medios de pago separados</h1>
      <Link className="underline" href="/sistema/caja">
        Volver a caja
      </Link>
      <p className="erp-notice">
        Simulación con importes y operaciones ficticias. No registra cobros, no
        afecta saldos ni clasifica billeteras históricas.
      </p>
      <MediosPrueba />
    </>
  );
}
