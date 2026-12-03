import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import { getCompany } from "@/lib/db/public";
import { demoConfig } from "@/lib/sistema/cpe-demo";

const variables = [
  "CPE_MODO",
  "CPE_DEMO_URL",
  "CPE_DEMO_TOKEN",
  "CPE_DEMO_RUC",
  "CPE_DEMO_SERIE_FACTURA",
  "CPE_DEMO_SERIE_BOLETA",
  "CPE_DEMO_SUPABASE_URL",
  "CPE_DEMO_RECEPTOR_DOCUMENTOS",
  "SUPABASE_SERVICE_ROLE_KEY",
];

export default async function ConfiguracionCpe() {
  await requireAccess(true);
  const company = await getCompany();
  const config = demoConfig(process.env);
  return (
    <>
      <Link className="underline" href="/sistema/facturacion">
        Volver a facturación
      </Link>
      <h1>Configuración de emisión electrónica</h1>
      <section className="erp-panel erp-card">
        <h2>Emisor de referencia</h2>
        <p>
          {company.name} · RUC {company.ruc}
        </p>
        <p>{company.address}</p>
        <p>
          Confirma razón social, domicilio fiscal, establecimiento y modalidad
          con la ficha oficial antes de emitir.
        </p>
        <a
          className="underline"
          href="https://e-consultaruc.sunat.gob.pe/cl-ti-itmrconsruc/jcrS00Alias"
        >
          Consulta RUC de SUNAT
        </a>
      </section>
      <section className="erp-panel erp-card">
        <h2>Proveedor de pruebas · NubeFact</h2>
        <p role="status">
          {config
            ? "Variables de sandbox válidas. Falta comprobar el envío con el proveedor."
            : "Sandbox deshabilitado o configuración incompleta."}
        </p>
        <p>
          Configura la cuenta demo, las series y un Supabase de pruebas con
          datos ficticios. Guarda el token y la clave de servicio como variables
          sensibles del servidor.
        </p>
        <ul>
          {variables.map((key) => (
            <li key={key}>
              <code>{key}</code> · {process.env[key] ? "Definida" : "Pendiente"}
            </li>
          ))}
        </ul>
        <a
          className="underline mr-4"
          href="https://vercel.com/nightcoreaqp1/sefting/settings/environment-variables"
        >
          Variables en Vercel
        </a>
        <a className="underline" href="https://www.nubefact.com/integracion">
          Integración NubeFact
        </a>
      </section>
      <section className="erp-panel erp-card">
        <h2>Emisión fiscal</h2>
        <p>
          Confirma con contabilidad si se usará un proveedor o el SEE del
          contribuyente. La consulta de validez y el envío de comprobantes son
          servicios distintos. La emisión real aún no está habilitada.
        </p>
        <a
          className="underline"
          href="https://orientacion.sunat.gob.pe/01-servicios-web-disponibles"
        >
          Servicios web de SUNAT
        </a>
      </section>
    </>
  );
}
