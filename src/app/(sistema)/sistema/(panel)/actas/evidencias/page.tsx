import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { EvidenciasBorrador } from "./evidencias-borrador";
export default async function EvidenciasPage() {
  const { profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  return (
    <>
      <p className="erp-label">TALLER / ACTAS</p>
      <h1>Laboratorio de evidencias</h1>
      <Link className="underline" href="/sistema/actas">
        Volver a actas
      </Link>
      <p className="erp-notice" role="note">
        Vista de desarrollo: utiliza únicamente fotografías y firmas ficticias.
        Nada se guarda ni se envía a Supabase. Las actas oficiales conservan la
        firma en papel.
      </p>
      <EvidenciasBorrador />
    </>
  );
}
