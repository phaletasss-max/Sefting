import Image from "next/image";
import Link from "next/link";
import { getCompany } from "@/lib/db/public";
import { WhatsApp } from "@/components/whatsapp";

export const revalidate = 3600;

const navigation = [
  { href: "/#servicios", label: "Servicios" },
  { href: "/repuestos", label: "Repuestos" },
  { href: "/#contacto", label: "Contacto" },
];

export default async function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const site = await getCompany();
  const phone = `tel:+${site.phone.replace(/\D/g, "")}`;
  return (
    <>
      <header className="site-header">
        <nav aria-label="Navegación principal" className="site-shell site-nav">
          <Link href="/" className="site-brand" aria-label="Inicio de Sefting">
            <Image
              src={site.logo}
              alt=""
              width={42}
              height={42}
              preload
              className="rounded-md"
            />
            <span>Sefting</span>
          </Link>
          <div className="site-nav-links">
            {navigation.map((item) => (
              <Link key={item.href} href={item.href}>
                {item.label}
              </Link>
            ))}
          </div>
          <WhatsApp
            numero={site.whatsapp}
            message="Hola, quiero hacer una consulta."
            outline
          >
            WhatsApp
          </WhatsApp>
        </nav>
      </header>
      <main>{children}</main>
      <footer className="site-footer">
        <div className="site-shell grid gap-8 py-10 sm:grid-cols-3">
          <div className="space-y-3">
            <Link href="/" className="site-brand">
              <Image
                src={site.logo}
                alt=""
                width={36}
                height={36}
                className="rounded-md"
              />
              <span>Sefting</span>
            </Link>
            <div>
              <p>{site.name}</p>
              <p className="text-zinc-400">RUC {site.ruc}</p>
            </div>
          </div>
          <address className="space-y-2 not-italic">
            <h2 className="font-semibold text-white">Contacto</h2>
            <p>{site.address}</p>
            <a className="block" href={phone}>
              {site.phone}
            </a>
            <a className="block break-all" href={`mailto:${site.email}`}>
              {site.email}
            </a>
          </address>
          <div className="space-y-2">
            <h2 className="font-semibold text-white">Sefting en redes</h2>
            {site.networks
              .filter((network) => network.url)
              .map((network) => (
                <a className="block" key={network.name} href={network.url}>
                  {network.name}
                </a>
              ))}
            <Link className="block" href="/privacidad">
              Privacidad
            </Link>
          </div>
        </div>
        <div className="site-shell pb-6">
          <Link className="text-xs text-zinc-400" href="/sistema">
            Acceso interno
          </Link>
        </div>
      </footer>
    </>
  );
}
