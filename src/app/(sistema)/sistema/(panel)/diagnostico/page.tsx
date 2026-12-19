import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import { DiagnosticoInventario } from "./inventario";

const modulos = [
  ["clientes", "Clientes y propietarios"],
  ["taller", "Ingreso y órdenes de taller"],
  ["mantenimiento", "Mantenimiento desde la ficha"],
  ["ventas", "Ventas y cobros"],
  ["inventario", "Inventario y Kardex"],
  ["repuestos_taller", "Consumo de repuestos en taller"],
  ["mostrador", "Venta de mostrador"],
  ["devoluciones", "Devoluciones de mostrador"],
  ["compras", "Compras y cuentas por pagar"],
  ["caja", "Caja y pagos a proveedores"],
  ["reportes", "Indicadores y cierres mensuales"],
  ["documentos_internos", "Documentos internos"],
  ["catalogo", "Catálogo de productos y servicios"],
  ["dashboard", "Vista general (General/Declaración)"],
  ["facturacion_electronica", "PDF de ventas y emisión SUNAT"],
  ["correcciones", "Corrección de clientes, cotizaciones, ventas y compras"],
  ["notas_credito", "Notas de crédito electrónicas"],
] as const;

export default async function Diagnostico() {
  const { client } = await requireAccess(true);
  const { data, error } = await client.rpc("diagnostico_erp");
  const entorno = process.env.VERCEL_ENV;
  const etiquetaEntorno =
    entorno === "production"
      ? "Producción"
      : entorno === "preview"
        ? "Vista previa"
        : "Desarrollo";
  const sha = process.env.VERCEL_GIT_COMMIT_SHA;
  const version =
    sha && /^[a-f0-9]{40}$/.test(sha) ? sha.slice(0, 7) : undefined;
  const estadoDisponible =
    !error && data && typeof data === "object" && !Array.isArray(data);

  return (
    <>
      <header className="erp-section-header">
        <div>
          <h1>Estado del ERP</h1>
          <p className="erp-muted">
            Entorno de la aplicación · {etiquetaEntorno}
            {version && ` · ${version}`}
          </p>
        </div>
        <Link className="btn btn-outline" href="/sistema">
          Volver al panel
        </Link>
      </header>
      <section className="erp-panel erp-card">
        <h2>Base de datos conectada</h2>
        <p className="erp-muted">
          Comprueba las tablas y operaciones requeridas por esta versión.
        </p>
        {estadoDisponible ? (
          <dl className="erp-grid mt-4">
            {modulos.map(([clave, modulo]) => (
              <div className="erp-panel erp-card" key={clave}>
                <dt>{modulo}</dt>
                <dd className="font-semibold">
                  {data[clave] === true
                    ? "Esquema disponible"
                    : "Requiere revisión"}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="erp-notice" role="alert">
            No se pudo ejecutar el diagnóstico. Revisa la conexión y las
            migraciones aplicadas al entorno.
          </p>
        )}
      </section>
      <DiagnosticoInventario />
      <section className="erp-panel erp-card">
        <h2>Verificación operativa</h2>
        <ul className="space-y-2">
          <li>
            Validar el flujo de ingreso, venta, cobro y cierre con los roles del
            taller.
          </li>
          <li>
            Confirmar qué base de datos usa cada entorno antes de registrar
            datos del cliente.
          </li>
          <li>
            Verificar la emisión fiscal con el emisor habilitado y una respuesta
            aceptada en el ambiente que corresponda.
          </li>
        </ul>
      </section>
    </>
  );
}
