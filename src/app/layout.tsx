import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { getCompany } from "@/lib/db/public";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const site = await getCompany();
  return {
    metadataBase: new URL(site.url),
    title: {
      default: `Sefting | Taller automotriz en ${site.city}`,
      template: "%s | Sefting",
    },
    description: site.description,
    icons: { icon: site.favicon },
    openGraph: {
      images: [
        { url: site.socialImage, width: 1200, height: 630, alt: site.name },
      ],
      locale: "es_PE",
      type: "website",
      siteName: site.name,
      title: `Sefting | Taller automotriz en ${site.city}`,
      description: site.description,
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-PE" className={GeistSans.variable}>
      <body>{children}</body>
    </html>
  );
}
