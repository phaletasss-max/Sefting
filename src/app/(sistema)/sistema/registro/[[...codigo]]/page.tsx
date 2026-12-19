import { z } from "zod";
import { adminClient } from "@/lib/sistema/admin";
import { session } from "@/lib/sistema/auth";
import {
  huellaInvitacion,
  leerCodigoInvitacion,
} from "@/lib/sistema/invitaciones";
import { nombresRol, roles } from "@/lib/sistema/schema";
import { logout } from "../../actions";
import { OpcionesAcceso } from "../../login/opciones";
import { abrirCodigo } from "../actions";
import { FormularioRegistro } from "../formulario";

const invitacionSchema = z.object({
  rol: z.enum(roles),
  correo: z.string().nullable(),
  exige_2fa: z.boolean(),
});

/** PT-11.7: crear cuenta con el enlace de un solo uso (sefting.vercel.app/<código>). */
export default async function Registro({
  params,
  searchParams,
}: {
  params: Promise<{ codigo?: string[] }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const partes = (await params).codigo ?? [];
  const { error } = await searchParams;
  const codigo = partes.length === 1 ? leerCodigoInvitacion(partes[0]) : null;
  const abierta = codigo ? await session() : null;
  const admin = codigo && !abierta ? adminClient() : null;
  const consulta =
    codigo && admin
      ? await admin.rpc("consultar_invitacion_cuenta_servicio", {
          p_huella: huellaInvitacion(codigo),
        })
      : null;
  const invitacion = invitacionSchema.safeParse(consulta?.data).data;

  return (
    <main className="erp-auth">
      <section className="erp-panel erp-auth-card">
        <p className="erp-label">ACCESO INTERNO</p>
        <h1>Crea tu cuenta</h1>
        <OpcionesAcceso registro />
        {abierta ? (
          <>
            <p className="erp-notice" role="status">
              Ya hay una sesión abierta como {abierta.profile.nombre}. El enlace
              sigue sin usarse: ábrelo en otro navegador o cierra esta sesión.
            </p>
            <form action={logout}>
              <button className="btn btn-outline">Cerrar sesión</button>
            </form>
          </>
        ) : codigo && invitacion ? (
          <>
            <p className="erp-muted">
              Invitación para el rol{" "}
              <strong>{nombresRol[invitacion.rol]}</strong>. El enlace sirve una
              sola vez.
            </p>
            <FormularioRegistro
              codigo={codigo}
              correo={invitacion.correo}
              exigeVerificacion={invitacion.exige_2fa}
            />
          </>
        ) : (
          <>
            {(partes.length > 0 || error) && (
              <p className="erp-notice" role="alert">
                {consulta?.error || (codigo && !admin)
                  ? "No se pudo revisar la invitación. Vuelve a intentar en un momento."
                  : "El código no sirve: ya se usó, venció, fue anulado o está incompleto. Pide uno nuevo al administrador."}
              </p>
            )}
            <p className="erp-muted">
              Para crear una cuenta necesitas un código del administrador. Pega
              el enlace completo o solo el código.
            </p>
            <form action={abrirCodigo} className="erp-form">
              <label>
                Enlace o código de invitación
                <input
                  name="codigo"
                  required
                  maxLength={300}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <button className="btn">Continuar</button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
