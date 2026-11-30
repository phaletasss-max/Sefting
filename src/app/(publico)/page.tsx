import { CarShowcase } from "@/components/car-showcase";
import { carMedia } from "@/lib/car-media";
import Link from "next/link";
import { site, services } from "@/content/site";
import { WhatsApp } from "@/components/whatsapp";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ v?: string }>;
}) {
  const { v } = await searchParams;
  const alternate = v === "b";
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
    sameAs: site.networks.map((n) => n.url).filter(Boolean),
  };
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(schema).replace(/</g, "\\u003c"),
        }}
      />
      {v === "auto" ? (
        <CarShowcase image={carMedia()} />
      ) : (
        <section
          className={
            alternate ? "bg-panel" : "bg-linear-to-br from-guinda to-negro"
          }
        >
          <div
            className={`mx-auto grid max-w-7xl items-center gap-8 px-4 py-14 md:grid-cols-2 md:px-8 md:py-24 ${alternate ? "text-center md:text-left" : ""}`}
          >
            <div className={alternate ? "md:order-2" : ""}>
              <p className="mb-4 font-bold uppercase tracking-widest text-acento">
                {site.commercialName}
              </p>
              <h1 className="max-w-xl text-5xl font-black tracking-tight md:text-7xl">
                {site.title}
              </h1>
              <p className="mt-5 text-lg text-zinc-200">{site.description}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/cita" className="btn">
                  Agendar cita
                </Link>
                <WhatsApp
                  message="Hola, quiero información sobre sus servicios."
                  outline
                >
                  Escribir por WhatsApp
                </WhatsApp>
              </div>
            </div>
            <div className="media-placeholder min-h-48 rounded-xl border border-white/15 md:min-h-80">
              Foto del taller pendiente
            </div>
          </div>
        </section>
      )}
      <div className="mx-auto max-w-7xl space-y-16 px-4 py-14 md:px-8">
        <section id="servicios" tabIndex={-1} className="scroll-mt-28">
          <h2 className="mb-6 text-3xl font-black">Servicios</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <Link
                id={`servicio-${service.slug}`}
                key={service.slug}
                href={`/servicios/${service.slug}`}
                className="group scroll-mt-32 rounded-xl border border-white/15 bg-panel p-6 hover:border-acento"
              >
                <p className="text-sm text-acento">{service.label}</p>
                <h3 className="my-3 text-xl font-bold">{service.name}</h3>
                <span className="text-sm underline">Ver servicio</span>
              </Link>
            ))}
          </div>
        </section>
        {v === "auto" && (
          <section aria-label="Catálogo de repuestos">
            <Link className="btn btn-outline" href="/repuestos">
              Ver catálogo de repuestos
            </Link>
          </section>
        )}
        <section>
          <h2 className="mb-6 text-3xl font-black">Trabajos del taller</h2>
          <div className="media-placeholder min-h-48 rounded-xl">
            Fotos de trabajos pendientes
          </div>
        </section>
        <section id="contacto" className="scroll-mt-28">
          <h2 className="mb-5 text-3xl font-black">Contacto</h2>
          <address className="mb-5 space-y-2 not-italic">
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
