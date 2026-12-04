import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { type FiltrosMaestro, MaestroArticulos } from "../productos/maestro";

export default async function Services({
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
          <p className="erp-label">TALLER</p>
          <h1>Servicios</h1>
        </div>
        <Link className="btn btn-outline" href="/sistema/taller#vehiculos">
          Ir a vehículos
        </Link>
      </header>
      <p>
        Catálogo de trabajos del taller con su precio de referencia. Las
        cotizaciones se registran desde la visita del vehículo.
      </p>
      <MaestroArticulos tipo="servicio" filtros={await searchParams} />
    </>
  );
}
