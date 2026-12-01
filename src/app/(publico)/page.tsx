import { CarShowcase } from "@/components/car-showcase";
import { carMedia } from "@/lib/car-media";
import { getCompany } from "@/lib/db/public";
import { MediaPlaceholder } from "@/components/media-placeholder";
import { ServiceIcon } from "@/components/service-icon";
import Link from "next/link";
import { services } from "@/content/site";
import { WhatsApp } from "@/components/whatsapp";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ v?: string }>;
}) {
  const [{ v }, site] = await Promise.all([searchParams, getCompany()]);
  const schema = {
    "@context": "https://schema.org",
    "@type": "AutoRepair",
    name: site.name,
    url: site.url,
    alternateName: site.commercialName,
    telephone: site.phone,
    email: site.email,
    image: new URL(site.socialImage, site.url).href,
    address: {
      "@type": "PostalAddress",
      streetAddress: site.street,
      addressLocality: site.city,
      postalCode: site.postalCode,
      addressCountry: "PE",
    },
    sameAs: site.networks.map((network) => network.url).filter(Boolean),
  };
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(schema).replace(/</g, "\\u003c"),
        }}
      />
      {v !== "a" && v !== "b" ? (
        <CarShowcase
          image={carMedia()}
          numero={site.whatsapp}
          ciudad={site.city}
        />
      ) : (
        <section className="border-b border-white/10 bg-neutral-950">
          <div className="site-shell site-section grid items-center gap-9 md:grid-cols-2">
            <div className={v === "b" ? "md:order-2" : ""}>
              <p className="mb-3 text-sm text-zinc-300">{site.city}, Perú</p>
              <h1 className="site-title">Taller automotriz</h1>
              <p className="mt-4 text-zinc-300">{site.description}</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link className="btn" href="/cita">
                  Agendar cita
                </Link>
                <WhatsApp
                  numero={site.whatsapp}
                  message="Hola, quiero consultar por sus servicios."
                  outline
                >
                  WhatsApp
                </WhatsApp>
              </div>
            </div>
            <MediaPlaceholder className="aspect-video" />
          </div>
        </section>
      )}
      <div className="site-shell site-section space-y-16">
        <section id="servicios" tabIndex={-1} className="scroll-mt-32">
          <h2 className="site-subtitle mb-6">Servicios</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <Link
                key={service.slug}
                id={`servicio-${service.slug}`}
                href={`/servicios/${service.slug}`}
                className="site-card group flex scroll-mt-32 items-center gap-4 p-5 hover:border-zinc-400"
              >
                <ServiceIcon
                  name={service.slug}
                  className="shrink-0 text-acento"
                />
                <div className="flex-1">
                  <h3 className="text-lg font-semibold">{service.name}</h3>
                  <p className="text-sm text-zinc-300">{service.label}</p>
                </div>
                <ServiceIcon
                  name="arrow"
                  className="size-4 shrink-0 text-zinc-400 group-hover:text-white"
                />
              </Link>
            ))}
          </div>
          <Link className="btn btn-outline mt-5" href="/repuestos">
            Ver catálogo de repuestos
          </Link>
        </section>
        <section>
          <h2 className="site-subtitle mb-6">Trabajos del taller</h2>
          <MediaPlaceholder className="min-h-48" />
        </section>
        <section id="contacto" className="scroll-mt-32">
          <h2 className="site-subtitle mb-5">Contacto</h2>
          <address className="mb-5 space-y-2 not-italic text-zinc-300">
            <p>{site.address}</p>
            <p>
              <a
                className="underline"
                href={`tel:+${site.phone.replace(/\D/g, "")}`}
              >
                {site.phone}
              </a>
            </p>
            <p>
              <a className="underline" href={`mailto:${site.email}`}>
                {site.email}
              </a>
            </p>
          </address>
          <a className="btn btn-outline" href={site.mapUrl}>
            Cómo llegar
          </a>
        </section>
      </div>
    </>
  );
}
