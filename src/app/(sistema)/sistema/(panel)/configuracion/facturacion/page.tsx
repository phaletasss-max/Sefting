import Link from "next/link";
import { EstadoConexionSunat } from "@/components/sistema/estado-conexion-sunat";
import { requireAccess } from "@/lib/sistema/auth";
import { leerConfigCpe } from "@/lib/sistema/cpe/config";
import {
  conSeriesConfiguradas,
  leerParametros,
} from "@/lib/sistema/parametros";
import { leerModoEmision } from "@/lib/sistema/emision-manual";
import { ModoEmisionSunat } from "./modo";
import { ProbarConexion } from "./probar";

const mensajeProveedor = `Buenos días. Somos una empresa peruana con taller mecánico y queremos emitir boletas y facturas electrónicas desde nuestro propio sistema. Por favor, confirmen:
1. ¿Están autorizados por SUNAT como PSE u OSE? ¿Con qué número de registro?
2. ¿Tienen API JSON con operaciones para generar, consultar y anular comprobantes? Envíen la documentación.
3. ¿Incluye boletas, facturas, notas de crédito y comunicación de baja?
4. ¿La API permite informar detracciones (SPOT) y ventas al crédito con cuotas?
5. ¿Entregan PDF, XML firmado y CDR? ¿Por cuántos años los guardan?
6. ¿Dan un ambiente de pruebas con su propia ruta y token?
7. ¿El certificado digital está incluido?
8. ¿Cuál es el costo mensual, cuántos documentos incluye y cuánto cuesta cada adicional?
9. ¿Podemos usar nuestras series (F001, B001) y continuar la numeración?`;

const variables = [
  ["CPE_PROVEEDOR", "simulado (para probar) o pse (proveedor real)"],
  ["CPE_AMBIENTE", "pruebas o produccion"],
  ["CPE_API_URL", "ruta (URL https) de la API de tu proveedor, solo modo pse"],
  [
    "CPE_API_TOKEN",
    "token de tu proveedor, solo modo pse; márcalo «Sensitive»",
  ],
  [
    "CPE_ESTABLECIMIENTO",
    "código de 4 dígitos del establecimiento; 0000 es el domicilio fiscal",
  ],
  [
    "CPE_SERIE_FACTURA y CPE_SERIE_BOLETA",
    "series autorizadas (F001, B001…) si no las defines en Series y parámetros",
  ],
  [
    "CPE_SERIE_NC_FACTURA y CPE_SERIE_NC_BOLETA",
    "series de notas de crédito; por defecto FC01 y BC01",
  ],
  [
    "CPE_PRIMER_NUMERO",
    "siguiente número si la serie ya tiene comprobantes emitidos en otro sistema (por defecto 1)",
  ],
  [
    "SUPABASE_SERVICE_ROLE_KEY",
    "clave de servicio de Supabase (ya la usa el sitio)",
  ],
] as const;

/** PT-11.6: estado, prueba e instrucciones de la conexión con SUNAT, dentro de Configuración. */
export default async function ConfiguracionFacturacion() {
  const { client } = await requireAccess(true);
  const estado = conSeriesConfiguradas(
    leerConfigCpe(),
    await leerParametros(client),
  );
  const modo = await leerModoEmision(client);
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">CONFIGURACIÓN</p>
          <h1>Facturación electrónica (SUNAT)</h1>
          <p className="erp-muted">
            Elige cómo se emiten las boletas y facturas: a mano en el portal de
            SUNAT o automáticamente con un proveedor autorizado (PSE/OSE).
          </p>
        </div>
        <Link className="btn btn-outline" href="/sistema/configuracion">
          Volver a configuración
        </Link>
      </header>

      {modo && (
        <section className="erp-panel erp-card">
          <h2>Modo de emisión</h2>
          <ModoEmisionSunat modo={modo.modo} proveedorListo={estado.listo} />
          {modo.pendientes > 0 && (
            <p className="erp-notice mt-3" role="status">
              {modo.pendientes} comprobante(s) preparado(s) por emitir en SUNAT.{" "}
              <Link className="underline" href="/sistema/declaracion">
                Verlos
              </Link>
            </p>
          )}
        </section>
      )}

      <section className="erp-panel erp-card">
        <h2>Conexión con el proveedor</h2>
        <EstadoConexionSunat estado={estado} />
        <div className="mt-4">
          <ProbarConexion />
        </div>
        <p className="erp-muted text-sm mt-3">
          La prueba consulta al proveedor un comprobante de la serie de boletas.
          No emite ni envía nada a SUNAT.{" "}
          <Link className="underline" href="/sistema/facturacion/sunat">
            Comprobantes por consultar
          </Link>
        </p>
      </section>

      <section className="erp-panel erp-card">
        <h2>Contratar el servicio: guía para la persona encargada</h2>
        <p>
          Contrátalo solo si quieren que las boletas y facturas salgan solas
          desde el sistema. Mientras tanto, el modo manual funciona sin costo en
          el portal de SUNAT.
        </p>
        <ol className="list-decimal pl-5 space-y-3 mt-3">
          <li>
            <strong>Busca en los registros oficiales.</strong> SUNAT publica la
            lista de{" "}
            <a
              className="underline"
              href="https://cpe.sunat.gob.pe/aliados/pse"
              target="_blank"
              rel="noreferrer"
            >
              proveedores autorizados (PSE)
            </a>{" "}
            y de{" "}
            <a
              className="underline"
              href="https://cpe.sunat.gob.pe/aliados/ose"
              target="_blank"
              rel="noreferrer"
            >
              operadores (OSE)
            </a>
            . No contrates a quien no aparezca allí.
          </li>
          <li>
            <strong>Pide cotización a dos o tres</strong> con este mensaje:
            <textarea
              className="mt-2 w-full"
              rows={9}
              readOnly
              aria-label="Mensaje para el proveedor"
              defaultValue={mensajeProveedor}
            />
          </li>
          <li>
            <strong>Compara las respuestas.</strong> Este sistema se conecta con
            una API JSON del estilo de Nubefact. Con otro formato hay que
            adaptar la conexión: pide su documentación antes de pagar.
          </li>
          <li>
            <strong>Firma a nombre de la empresa.</strong> El encargado da de
            alta al proveedor en SUNAT con la Clave SOL. La Clave SOL y el token
            no se envían por chat ni por correo.
          </li>
          <li>
            <strong>Prueba primero.</strong> Emite en el ambiente de pruebas una
            boleta, una factura, una nota de crédito y una baja. Recién con las
            cuatro aceptadas se pasa a producción.
          </li>
        </ol>
      </section>

      <section className="erp-panel erp-card">
        <h2>Qué revisa el sistema antes de enviar a SUNAT</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            Emisor con RUC, razón social, dirección fiscal y establecimiento.
          </li>
          <li>
            Factura: RUC del cliente con dígito verificador correcto, razón
            social y dirección. Boleta de más de S/ 700: DNI del cliente.
          </li>
          <li>
            Serie de 4 caracteres que empieza con F (factura) o B (boleta) y
            número correlativo, asignado una sola vez.
          </li>
          <li>
            Detalle, unidad, valor sin IGV, IGV de 18 % y total que cuadran
            entre sí; forma de pago y cuotas si es al crédito.
          </li>
          <li>
            Ventas cobradas, o al crédito con factura, y según el régimen
            tributario registrado.
          </li>
        </ul>
        <p className="erp-muted text-sm mt-3">
          La validación final siempre la hace SUNAT: el comprobante vale cuando
          responde «aceptado». Hasta entonces la venta no entra en Declaración.
        </p>
      </section>

      <section className="erp-panel erp-card">
        <h2>Cómo conectar un proveedor, paso a paso</h2>
        <ol className="list-decimal pl-5 space-y-4">
          <li>
            <strong>Con tu contador, antes de conectar.</strong> Confirma que la
            empresa está habilitada como emisor electrónico en SUNAT y con qué
            proveedor (PSE u OSE) emitirá; las series autorizadas (por ejemplo
            F001 y B001) y el último número emitido de cada una; y el código del
            establecimiento (0000 es el domicilio fiscal). Llena{" "}
            <Link className="underline" href="/sistema/configuracion/empresa">
              Datos de la empresa
            </Link>{" "}
            (razón social, RUC y dirección fiscal) y las series en{" "}
            <Link
              className="underline"
              href="/sistema/configuracion/parametros"
            >
              Series y parámetros
            </Link>
            .
          </li>
          <li>
            <strong>Obtén la ruta y el token del proveedor.</strong> El sistema
            trabaja con proveedores con API JSON del estilo de Nubefact
            (operaciones «generar_comprobante» y «consultar_comprobante»). En el
            panel del proveedor, en su sección de integración o API (en
            Nubefact, «API (Integración)»), copia la <strong>ruta</strong> (una
            URL https) y el <strong>token</strong>. Pide primero los del
            ambiente de pruebas (demo). El token es como una contraseña: no lo
            envíes por chat ni lo guardes en documentos; si se filtra, genera
            uno nuevo en el panel del proveedor y reemplázalo.
          </li>
          <li>
            <strong>Carga la conexión en Vercel, no en el sistema.</strong> El
            token no se escribe en esta pantalla ni en el código: vive en las
            variables del servidor. En Vercel → tu proyecto → Settings →
            Environment Variables, crea para el entorno Production:{" "}
            <code>CPE_PROVEEDOR=pse</code>, <code>CPE_AMBIENTE=pruebas</code>,{" "}
            <code>CPE_API_URL</code> con la ruta, <code>CPE_API_TOKEN</code> con
            el token (marca «Sensitive») y <code>CPE_ESTABLECIMIENTO=0000</code>
            . Después ve a Deployments → el último despliegue → Redeploy: el
            servidor lee los valores nuevos recién al volver a desplegar.
          </li>
          <li>
            <strong>Prueba.</strong> Vuelve a esta página y pulsa «Probar
            conexión». Luego, desde una venta pagada, reserva y envía una boleta
            y una factura de prueba, y revisa que el PDF, el XML y el CDR abran
            desde la venta. Para practicar sin proveedor, usa{" "}
            <code>CPE_PROVEEDOR=simulado</code> (sin validez tributaria).
          </li>
          <li>
            <strong>Pasa a producción.</strong> Cambia <code>CPE_API_URL</code>{" "}
            y <code>CPE_API_TOKEN</code> por los de producción y pon{" "}
            <code>CPE_AMBIENTE=produccion</code>. Si la serie ya tiene
            comprobantes emitidos en otro sistema, pon en{" "}
            <code>CPE_PRIMER_NUMERO</code> el siguiente número. Haz Redeploy,
            emite el primer comprobante real y verifícalo en la{" "}
            <a
              className="underline"
              href="https://ww3.sunat.gob.pe/ol-ti-itconsvalicpe/ConsValiCpe.htm"
              target="_blank"
              rel="noreferrer"
            >
              consulta de validez de SUNAT
            </a>
            .
          </li>
          <li>
            <strong>Si un envío queda «por confirmar»</strong> (corte de red),
            usa «Consultar estado» en la venta. No vuelvas a emitir: el número
            ya está reservado.
          </li>
        </ol>
        <p className="erp-notice mt-4" role="note">
          Las facturas con servicio de mantenimiento o reparación de más de S/
          700 pueden estar sujetas a detracción del 12 %. El envío automático
          todavía no la informa, así que el sistema no deja enviarlas por el
          proveedor: se emiten en el portal de SUNAT con el modo manual.
        </p>
        <details className="mt-4">
          <summary>Variables de entorno</summary>
          <div className="erp-table-wrap">
            <table className="erp-table">
              <tbody>
                {variables.map(([nombre, uso]) => (
                  <tr key={nombre}>
                    <th scope="row">
                      <code>{nombre}</code>
                    </th>
                    <td>{uso}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </>
  );
}
