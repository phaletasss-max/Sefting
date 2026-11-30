import Image from "next/image";
import Link from "next/link";
import { site } from "@/content/site";
import { WhatsApp } from "@/components/whatsapp";

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <header className="sticky top-0 z-10 border-b border-white/15 bg-negro">
        <nav
          aria-label="Navegación principal"
          className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-8"
        >
          <Link
            href="/"
            className="flex items-center gap-2 text-xl font-black tracking-widest"
            aria-label="Inicio de Sefting"
          >
            <Image
              src={site.logo}
              alt=""
              width={48}
              height={48}
              priority
              className="rounded-md"
            />
            <span>
              SEFTING<span className="text-acento">.</span>
            </span>
          </Link>
          <WhatsApp message="Hola, quiero hacer una consulta." outline>
            WhatsApp
          </WhatsApp>
          <div className="flex w-full gap-5 text-sm md:order-[0] md:w-auto">
            <Link href="/#servicios">Servicios</Link>
            <Link href="/repuestos">Repuestos</Link>
            <Link href="/#contacto">Contacto</Link>
          </div>
        </nav>
      </header>
      <main>{children}</main>
      <footer className="border-t border-white/15">
        <div className="mx-auto flex max-w-7xl flex-wrap gap-5 px-4 py-8 text-sm md:px-8">
          <strong>{site.name}</strong>
          <span>RUC {site.ruc}</span>
          {site.networks
            .filter((network) => network.url)
            .map((network) => (
              <a key={network.name} href={network.url}>
                {network.name}
              </a>
            ))}
          <Link href="/privacidad">Privacidad</Link>
        </div>
      </footer>
    </>
  );
}
