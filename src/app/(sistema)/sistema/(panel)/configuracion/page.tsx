import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";

const secciones = [
  {
    href: "/sistema/configuracion/ubicaciones",
    titulo: "Sedes, almacenes y bahías",
    detalle:
      "Administra ubicaciones del taller y almacenes sin modificar su historial.",
  },
  {
    href: "/sistema/configuracion/empresa",
    titulo: "Datos de la empresa y logo",
    detalle:
      "Razón social, RUC, dirección, teléfonos, cuentas bancarias y el logo de todos los PDF.",
  },
  {
    href: "/sistema/configuracion/parametros",
    titulo: "Series y parámetros",
    detalle:
      "Vigencia de cotizaciones, tope de descuento, formas de pago, series de comprobantes y método de costeo.",
  },
  {
    href: "/sistema/configuracion/catalogos",
    titulo: "Catálogos",
    detalle:
      "Puntos de la revisión del acta y del control de calidad, precio y tiempo estándar de los servicios, y categorías de productos.",
  },
  {
    href: "/sistema/configuracion/plantillas",
    titulo: "Plantillas de mensaje",
    detalle:
      "Textos de WhatsApp y correo para el cliente: vehículo recibido, cotización lista, avance, listo para recoger y recordatorio.",
  },
];

export default async function Configuracion() {
  await requireAccess(true);
  return (
    <>
      <p className="erp-label">SISTEMA</p>
      <h1>Configuración</h1>
      <p className="erp-muted">
        Solo el administrador cambia la configuración. Cada cambio queda en la
        auditoría.
      </p>
      <div className="erp-grid">
        {secciones.map((s) => (
          <Link key={s.href} href={s.href} className="erp-card erp-panel">
            <strong>{s.titulo}</strong>
            <p className="erp-muted">{s.detalle}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
