import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { type FiltrosMaestro, MaestroArticulos } from "./maestro";

export default async function Supplies({
  searchParams,
}: {
  searchParams: Promise<FiltrosMaestro>;
}) {
  const { profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">LOGÍSTICA Y STOCK</p>
          <h1>Repuestos e insumos</h1>
        </div>
        <Link href="/sistema/inventario" className="btn btn-outline">
          Ver existencias
        </Link>
      </header>
      <MaestroArticulos tipo="almacenable" filtros={await searchParams} />
    </>
  );
}
