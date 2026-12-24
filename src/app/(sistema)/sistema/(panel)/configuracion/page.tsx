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
  {
    href: "/sistema/configuracion/correo",
    titulo: "Correo (Gmail)",
    detalle:
      "Conecta el Gmail del negocio para enviar cotizaciones y comprobantes en PDF, y prueba la conexión.",
  },
  {
    href: "/sistema/configuracion/correo/enviados",
    titulo: "Correos enviados",
    detalle:
      "Qué se envió, a quién y quién lo pidió. Aquí se revisan los envíos sin confirmar.",
  },
  {
    href: "/sistema/configuracion/facturacion",
    titulo: "Facturación electrónica (SUNAT)",
    detalle:
      "Estado de la conexión con el proveedor PSE/OSE, prueba de conexión y pasos para cargar la ruta y el token.",
  },
  {
    href: "/sistema/configuracion/interruptores",
    titulo: "Interruptores operativos",
    detalle:
      "Habilita con motivo las funciones que nacen apagadas: adicionales de la OT, devoluciones parciales y reembolso por banco.",
  },
  {
    href: "/sistema/configuracion/cuentas",
    titulo: "Crear cuenta y accesos",
    detalle:
      "Enlaces de un solo uso para crear cuentas, roles, contraseñas olvidadas y Google Authenticator de cada persona.",
  },
  {
    href: "/sistema/cuenta",
    titulo: "Mi cuenta",
    detalle:
      "Tu contraseña y tu verificación en dos pasos con Google Authenticator u otra aplicación de códigos.",
  },
];

/** PT-11.6: lo mínimo para empezar a operar, en orden. */
const puestaEnMarcha = [
  [
    "/sistema/configuracion/empresa",
    "Datos de la empresa",
    "razón social, RUC y dirección fiscal; sin ellos no se emiten boletas ni facturas.",
  ],
  [
    "/sistema/configuracion/parametros",
    "Series y parámetros",
    "series de boletas y facturas, vigencia de las cotizaciones y formas de pago.",
  ],
  [
    "/sistema/configuracion/catalogos",
    "Catálogos",
    "servicios con su precio, y puntos de revisión del acta y del control de calidad.",
  ],
  [
    "/sistema/configuracion/cuentas",
    "Cuentas",
    "una cuenta por trabajador con su rol; envíale su enlace de un solo uso.",
  ],
  [
    "/sistema/configuracion/facturacion",
    "Facturación electrónica",
    "conecta el proveedor de SUNAT, primero en el ambiente de pruebas.",
  ],
  [
    "/sistema/cuenta",
    "Verificación en dos pasos",
    "obligatoria para administradores; para los demás, según lo que elijas en su cuenta.",
  ],
] as const;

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
      <section className="erp-panel erp-card">
        <h2>Puesta en marcha, en este orden</h2>
        <ol className="list-decimal pl-5 space-y-1">
          {puestaEnMarcha.map(([href, titulo, detalle]) => (
            <li key={href}>
              <Link className="underline font-semibold" href={href}>
                {titulo}
              </Link>
              : {detalle}
            </li>
          ))}
        </ol>
      </section>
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
