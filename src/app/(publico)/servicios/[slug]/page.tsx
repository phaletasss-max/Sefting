import { WhatsApp } from "@/components/whatsapp";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { services } from "@/content/site";

type Props = { params: Promise<{ slug: string }> };
export function generateStaticParams() {
  return services.map(({ slug }) => ({ slug }));
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const current = services.find((item) => item.slug === slug);
  return current
    ? {
        title: current.name,
        description: current.items.join(". ") + ".",
        alternates: { canonical: `/servicios/${slug}` },
      }
    : {};
}
export default async function ServicePage({ params }: Props) {
  const { slug } = await params;
  const service = services.find((item) => item.slug === slug);
  if (!service) notFound();
  return (
    <section className="mx-auto max-w-7xl px-4 py-14 md:px-8">
      <p className="text-acento">{service.label}</p>
      <h1 className="mb-8 mt-2 text-4xl font-black md:text-6xl">
        {service.name}
      </h1>
      <div className="grid gap-8 md:grid-cols-2">
        <div>
          <h2 className="text-xl font-bold">Qué incluye</h2>
          <ul className="mb-8 mt-4 list-disc space-y-2 pl-6">
            {service.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-3">
            <Link className="btn" href={`/cita?servicio=${slug}`}>
              Agendar cita
            </Link>
            <WhatsApp
              message={`Hola, quiero consultar sobre ${service.name}.`}
              outline
            >
              Consultar por WhatsApp
            </WhatsApp>
            {slug === "repuestos" && (
              <Link className="btn btn-outline" href="/repuestos">
                Ver catálogo
              </Link>
            )}
          </div>
        </div>
        <div className="media-placeholder min-h-56 rounded-xl">
          Fotos del servicio pendientes
        </div>
      </div>
    </section>
  );
}
