import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import { configCorreo } from "@/lib/sistema/correo-cotizacion";
import { ProbarGmail } from "./probar";

const nombres = {
  gmail: "Gmail configurado",
  resend: "Resend",
  simulado: "Simulado: no envía correos",
} as const;

/** PT-34.1: estado e instrucciones del correo. Las claves viven solo en el servidor. */
export default async function ConfiguracionCorreo() {
  await requireAccess(true);
  const config = configCorreo(process.env);
  const pedido = process.env.SEFTING_CORREO_HABILITADO === "1";
  return (
    <>
      <p className="erp-label">CONFIGURACIÓN</p>
      <h1>Correo (Gmail)</h1>
      <p className="erp-muted">
        Envía cotizaciones, comprobantes, actas, estados de cuenta y órdenes de
        compra en PDF desde el Gmail del negocio.
      </p>
      <Link
        className="btn btn-outline"
        href="/sistema/configuracion/correo/enviados"
      >
        Ver correos enviados
      </Link>
      <section className="erp-panel erp-card mt-5">
        <h2>Estado</h2>
        <p>
          <span
            className="erp-estado"
            data-tono={config && config.modo !== "simulado" ? "ok" : "aviso"}
          >
            {config
              ? nombres[config.modo]
              : pedido
                ? "Configuración incompleta"
                : "Sin conectar"}
          </span>
        </p>
        {config && (
          <p className="mt-3">
            Remitente: <strong>{config.from}</strong>
            {config.copia && <> · copia de archivo: {config.copia}</>}
          </p>
        )}
        {!config && pedido && (
          <p className="mt-3">
            El correo está encendido, pero falta una variable o tiene un formato
            inválido. Repite los pasos de abajo.
          </p>
        )}
        {config?.modo === "gmail" && (
          <div className="mt-3">
            <ProbarGmail />
          </div>
        )}
      </section>
      <section className="erp-panel erp-card mt-5">
        <h2>Conectar Gmail</h2>
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            En <strong>console.cloud.google.com</strong>, crea un proyecto y
            habilita <strong>Gmail API</strong>.
          </li>
          <li>
            En la pantalla de consentimiento elige usuarios externos, agrega el
            permiso <code>gmail.send</code> y pasa la aplicación a{" "}
            <strong>En producción</strong>. En modo de prueba, la conexión
            caduca cada 7 días.
          </li>
          <li>
            Crea un ID de cliente de OAuth de tipo{" "}
            <strong>Aplicación de escritorio</strong>.
          </li>
          <li>
            En una PC con el proyecto, ejecuta{" "}
            <code>npm run gmail:conectar</code> y entra con el Gmail del
            negocio. Google mostrará un aviso de aplicación no verificada,
            porque es de uso propio.
          </li>
          <li>
            Copia las variables que muestra en Vercel, márcalas como sensibles y
            vuelve a publicar.
          </li>
        </ol>
        <p className="erp-muted text-sm mt-3">
          El permiso solo deja enviar: el sistema no puede leer ni borrar
          correos. Se retira cuando quieras desde la cuenta de Google.
        </p>
      </section>
    </>
  );
}
