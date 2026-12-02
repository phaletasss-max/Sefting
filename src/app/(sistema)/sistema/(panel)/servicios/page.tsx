import Link from "next/link";
import { notFound } from "next/navigation";
import { services } from "@/content/site";
import { requireAccess } from "@/lib/sistema/auth";

export default async function Services() {
  const { profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  return (
    <>
      <p className="erp-label">TALLER</p>
      <h1>Servicios</h1>
      <p>
        Consulta los trabajos del taller. Las cotizaciones se registran desde la
        visita del vehículo.
      </p>
      <div className="erp-grid">
        {services.map((service) => (
          <article className="erp-panel erp-card" key={service.slug}>
            <h2>{service.name}</h2>
            <ul className="list-disc pl-5">
              {service.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <Link className="btn btn-outline mt-4" href="/sistema/taller#vehiculos">
        Ir a vehículos
      </Link>
    </>
  );
}
