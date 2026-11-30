import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { site } from "@/content/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: site.name, template: "%s | Sefting" },
  description: `${site.description}. ${site.title}.`,
  icons: { icon: site.favicon },
  openGraph: {
    images: [
      { url: site.socialImage, width: 1200, height: 630, alt: site.name },
    ],
    locale: "es_PE",
    type: "website",
    siteName: site.name,
    title: site.name,
    description: `${site.description}. ${site.title}.`,
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-PE" className={GeistSans.variable}>
      <body>{children}</body>
    </html>
  );
}
