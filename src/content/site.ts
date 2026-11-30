export const MOSTRAR_PRECIOS = false;

const address = "Ricardo Palma 139, Huancayo 12004, Perú";
const configuredWhatsApp =
  process.env.NEXT_PUBLIC_WHATSAPP_NUMBER?.replace(/\D/g, "") ?? "";
const normalizedWhatsApp = /^9\d{8}$/.test(configuredWhatsApp)
  ? `51${configuredWhatsApp}`
  : configuredWhatsApp;

export const site = {
  name: "SEFTING E.I.R.L.",
  commercialName: "Servicio Eficiente de Técnicos e Ingenieros",
  ruc: "20602466516",
  url: process.env.NEXT_PUBLIC_SITE_URL || "https://sefting.vercel.app",
  whatsapp: /^519\d{8}$/.test(normalizedWhatsApp)
    ? normalizedWhatsApp
    : "51948484655",
  phone: "+51 948 484 655",
  email: "seftinge@gmail.com",
  title: "Todo para tu vehículo en un solo lugar",
  description: "Servicios automotrices, mecánica y repuestos",
  address,
  street: "Ricardo Palma 139",
  city: "Huancayo",
  postalCode: "12004",
  mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`,
  logo: "/media/logo-sefting.webp",
  favicon: "/media/favicon-sefting.png",
  socialImage: "/media/sefting-og.webp",
  networks: [
    { name: "TikTok", url: "https://www.tiktok.com/@sefting1" },
    { name: "Instagram", url: "https://www.instagram.com/seftingeirl/" },
    { name: "Facebook", url: "" },
  ],
};

export const services = [
  {
    slug: "mecanica-general",
    name: "Mecánica general",
    label: "Mantenimiento",
    items: [
      "Revisión del vehículo",
      "Mantenimiento preventivo",
      "Diagnóstico mecánico",
    ],
  },
  {
    slug: "repuestos",
    name: "Repuestos",
    label: "Autopartes",
    items: [
      "Consulta de repuestos",
      "Búsqueda por marca y modelo",
      "Cotización de autopartes",
    ],
  },
  {
    slug: "conversion-a-glp",
    name: "Conversión a GLP",
    label: "Sistema GLP",
    items: [
      "Evaluación del vehículo",
      "Consulta de compatibilidad",
      "Coordinación de la conversión",
    ],
  },
  {
    slug: "grua",
    name: "Servicio de grúa",
    label: "Traslado",
    items: [
      "Consulta de disponibilidad",
      "Coordinación del recojo",
      "Traslado del vehículo",
    ],
  },
  {
    slug: "planchado-y-pintura",
    name: "Planchado y pintura",
    label: "Carrocería",
    items: [
      "Evaluación de daños",
      "Planchado de carrocería",
      "Pintura automotriz",
    ],
  },
  {
    slug: "torneria",
    name: "Tornería",
    label: "Mecanizado",
    items: [
      "Revisión de la pieza",
      "Consulta de medidas",
      "Evaluación del trabajo de tornería",
    ],
  },
];

export function whatsapp(message: string) {
  return /^\d{8,15}$/.test(site.whatsapp)
    ? `https://wa.me/${site.whatsapp}?text=${encodeURIComponent(message)}`
    : null;
}
