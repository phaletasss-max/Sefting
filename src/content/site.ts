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
  url: process.env.NEXT_PUBLIC_SITE_URL || "https://sefting2.vercel.app",
  whatsapp: /^519\d{8}$/.test(normalizedWhatsApp)
    ? normalizedWhatsApp
    : "51948484655",
  phone: "+51 948 484 655",
  email: "seftinge@gmail.com",
  title: "Todo para tu vehículo en un solo lugar",
  description: "Mecánica, mantenimiento y servicios automotrices",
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
    name: "Cambio de repuestos",
    label: "Servicio de taller",
    items: [
      "Evaluación de la pieza",
      "Revisión de compatibilidad",
      "Cotización del cambio",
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

export function whatsapp(message: string, numero: string) {
  return /^\d{8,15}$/.test(numero)
    ? `https://wa.me/${numero}?text=${encodeURIComponent(message)}`
    : null;
}

export const carStops = [
  {
    slug: "mecanica-general",
    short: "Mecánica",
    hotspot: [77, 49],
    camara: { x: 64, y: 48, zoom: 1.35 },
    description:
      "Diagnóstico y mantenimiento para el motor y los sistemas del vehículo.",
    includes: [
      "Escaneo y revisión general",
      "Cambio de aceite y filtros",
      "Afinamiento y cambio de bujías",
    ],
  },
  {
    slug: "conversion-a-glp",
    short: "GLP",
    hotspot: [16, 41],
    camara: { x: 31, y: 46, zoom: 1.45 },
    description:
      "Consulta la instalación de un sistema GLP compatible con tu vehículo.",
    includes: [
      "Conversión GLP de quinta generación",
      "Opciones de tanque Landirenzo",
      "Opciones de tanque Tomasetto Achille",
    ],
  },
  {
    slug: "planchado-y-pintura",
    short: "Pintura",
    hotspot: [52, 51],
    camara: { x: 52, y: 48, zoom: 1.48 },
    description: "Revisión y corrección del acabado de la carrocería.",
    includes: [
      "Evaluación de daños",
      "Corrección de pintura",
      "Abrillantado óptico",
    ],
  },
  {
    slug: "torneria",
    short: "Tornería",
    hotspot: [73, 82],
    camara: { x: 62, y: 65, zoom: 1.38 },
    description:
      "Consulta los trabajos de ajuste y recuperación según la pieza.",
    includes: [
      "Rectificación de discos de freno",
      "Embocinado de cáliper",
      "Prensado de rótulas y terminales",
    ],
  },
  {
    slug: "repuestos",
    short: "Cambio de piezas",
    hotspot: [44, 83],
    camara: { x: 49, y: 64, zoom: 1.36 },
    description:
      "Solicita una revisión y cotiza el cambio de las piezas que necesita tu vehículo.",
    includes: [
      "Cambio de filtros",
      "Cambio de pastillas y zapatas de freno",
      "Revisión de suspensión y amortiguadores",
    ],
  },
  {
    slug: "grua",
    short: "Grúa",
    hotspot: [91, 64],
    camara: { x: 71, y: 56, zoom: 1.35 },
    description: "Solicita una grúa y coordina el traslado del vehículo.",
    includes: [
      "Consulta de disponibilidad",
      "Coordinación de recojo",
      "Traslado del vehículo",
    ],
  },
].map((stop) => ({
  ...stop,
  name:
    services.find((service) => service.slug === stop.slug)?.name ?? stop.short,
}));
