import { Desplegable } from "@/components/sistema/desplegable";
import type { requireAccess } from "@/lib/sistema/auth";
import { configCorreo, correoValido } from "@/lib/sistema/correo-cotizacion";
import {
  estadoDocumentoCorreo,
  estadosEnvioCorreo,
  type ClaseDocumento,
} from "@/lib/sistema/correos-enviados";
import { dateTime } from "@/lib/sistema/taller";
import { CorreoProveedor, EnviarDocumento } from "./correo-documento-form";

/**
 * PT-34.2: «Enviar por correo» de un documento. No aparece si el correo está apagado, si el
 * documento todavía no se puede enviar o si falta aplicar su SQL.
 */
export async function CorreoDocumento({
  client,
  clase,
  referencia,
  campos = {},
  proveedor,
}: {
  client: Awaited<ReturnType<typeof requireAccess>>["client"];
  clase: ClaseDocumento;
  referencia: string;
  /** Datos del documento que se ve en pantalla, como el rango de fechas. */
  campos?: Record<string, string>;
  /** Solo en la orden de compra: permite registrar su correo aquí mismo. */
  proveedor?: string;
}) {
  if (!configCorreo(process.env)) return null;
  const q = await client.rpc("estado_correo_documento_erp", {
    p_clase: clase,
    p_referencia: referencia,
  });
  const r = estadoDocumentoCorreo.safeParse(q.data);
  if (q.error || !r.success || r.data.impedimento) return null;
  const { envios } = r.data;
  const correo = correoValido.safeParse(r.data.correo);
  const enCurso = envios.some((e) => e.estado === "reservado");
  return (
    <Desplegable etiqueta="Enviar por correo" etiquetaAbierta="Cerrar">
      {envios.length > 0 && (
        <ul className="erp-muted text-sm">
          {envios.map((e) => (
            <li key={e.registrada}>
              {dateTime.format(new Date(e.registrada))} ·{" "}
              {estadosEnvioCorreo[e.estado] ?? e.estado} · {e.destinatario}
            </li>
          ))}
        </ul>
      )}
      {enCurso ? (
        <p>Hay un envío en curso. Recarga la página en unos minutos.</p>
      ) : correo.success ? (
        <EnviarDocumento
          campos={{ ...campos, clase, referencia }}
          correo={correo.data}
        />
      ) : proveedor ? (
        <p>El proveedor no tiene un correo registrado.</p>
      ) : (
        <p>El cliente no tiene un correo registrado. Agrégalo en su ficha.</p>
      )}
      {proveedor && (
        <CorreoProveedor
          key={r.data.correo}
          proveedor={proveedor}
          compra={referencia}
          correo={r.data.correo}
        />
      )}
    </Desplegable>
  );
}
