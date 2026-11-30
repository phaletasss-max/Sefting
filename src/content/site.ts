export const site = {
  name: "Sefting E.I.R.L.",
  url: process.env.NEXT_PUBLIC_SITE_URL || "https://sefting.vercel.app",
  whatsapp: process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "",
  title: "Tu vehículo, en buenas manos",
  alternateTitle: "Soluciones para tu vehículo",
  description: "Mecánica, repuestos y servicios para tu vehículo.",
  address: "{{TODO: dirección y ciudad}}",
  hours: "{{TODO: horario de atención}}",
  mapUrl: "",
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
