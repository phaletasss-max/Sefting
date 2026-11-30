import Link from "next/link";
import { site, services } from "@/content/site";
import { WhatsApp } from "@/components/whatsapp";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ v?: string }>;
}) {
  const alternate = (await searchParams).v === "b";
  const schema = {
    "@context": "https://schema.org",
    "@type": "AutoRepair",
    name: site.name,
    url: site.url,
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
              Taller automotriz
            </p>
            <h1 className="max-w-xl text-5xl font-black tracking-tight md:text-7xl">
              {alternate ? site.alternateTitle : site.title}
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
      <div className="mx-auto max-w-7xl space-y-16 px-4 py-14 md:px-8">
        <section id="servicios" className="scroll-mt-28">
          <h2 className="mb-6 text-3xl font-black">Servicios</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <Link
                key={service.slug}
                href={`/servicios/${service.slug}`}
                className="group rounded-xl border border-white/15 bg-panel p-6 hover:border-acento"
              >
                <p className="text-sm text-acento">{service.label}</p>
                <h3 className="my-3 text-xl font-bold">{service.name}</h3>
                <span className="text-sm underline">Ver servicio</span>
              </Link>
            ))}
          </div>
        </section>
        <section>
          <h2 className="mb-6 text-3xl font-black">Trabajos del taller</h2>
          <div className="media-placeholder min-h-48 rounded-xl">
            Fotos de trabajos pendientes
          </div>
        </section>
        <section id="contacto" className="scroll-mt-28">
          <h2 className="mb-5 text-3xl font-black">Contacto</h2>
          <p>{site.address}</p>
          <p>{site.hours}</p>
          {site.mapUrl ? (
            <a className="underline" href={site.mapUrl}>
              Ver mapa
            </a>
          ) : (
            <p>Mapa pendiente de ubicación confirmada.</p>
          )}
          {!site.whatsapp && <p>WhatsApp pendiente de confirmación.</p>}
        </section>
      </div>
    </>
  );
}
