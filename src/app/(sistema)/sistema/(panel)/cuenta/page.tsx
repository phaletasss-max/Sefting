import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";

const nombresRol: Record<string, string> = {
  admin: "Administrador",
  vendedor: "Vendedor",
  caja: "Caja",
  mecanico: "Mecánico",
  almacen: "Almacén",
};

/** PT-11.5: cada persona cambia su contraseña y activa su verificación en dos pasos. */
export default async function MiCuenta() {
  const { client, user, profile } = await requireAccess();
  const factores = await client.auth.mfa.listFactors();
  const verificacion = (factores.data?.totp.length ?? 0) > 0;
  const admin = profile.rol === "admin";
  return (
    <>
      <p className="erp-label">SISTEMA</p>
      <h1>Mi cuenta</h1>
      <Link className="btn btn-outline" href="/sistema/cuenta/guia">Guía de trabajo de mi rol</Link>
      <section className="erp-panel erp-card">
        <h2>Datos</h2>
        <dl className="erp-kpis mt-3">
          <div className="erp-panel erp-kpi">
            <dt>Nombre</dt>
            <dd className="erp-kpi-valor erp-kpi-texto">{profile.nombre}</dd>
          </div>
          <div className="erp-panel erp-kpi">
            <dt>Correo para entrar</dt>
            <dd className="erp-kpi-valor erp-kpi-texto break-all">
              {user.email ?? "—"}
            </dd>
          </div>
          <div className="erp-panel erp-kpi">
            <dt>Rol</dt>
            <dd className="erp-kpi-valor erp-kpi-texto">
              {nombresRol[profile.rol] ?? profile.rol}
            </dd>
          </div>
        </dl>
        <p className="erp-muted mt-3">
          El nombre, el rol y la sede los cambia un administrador en Seguridad.
        </p>
      </section>

      <section className="erp-panel erp-card">
        <h2>Contraseña</h2>
        <p>
          Usa al menos 14 caracteres que no uses en otro sitio. El sistema
          rechaza contraseñas que aparecen en filtraciones conocidas.
        </p>
        <Link className="btn mt-3" href="/sistema/contrasena">
          Cambiar contraseña
        </Link>
        <p className="erp-muted mt-3">
          ¿La olvidaste? Pide a un administrador una contraseña temporal; al
          entrar con ella, el sistema te pedirá una nueva.
        </p>
      </section>

      <section className="erp-panel erp-card">
        <h2>Verificación en dos pasos</h2>
        <p>
          <strong>{verificacion ? "Activa" : "No activada"}</strong>
          {verificacion
            ? ": al entrar se pide tu contraseña y el código de tu aplicación."
            : admin
              ? ": es obligatoria para administradores."
              : ": es opcional para tu rol y protege tu cuenta si alguien conoce tu contraseña."}
        </p>
        {!verificacion && (
          <Link className="btn mt-3" href="/sistema/mfa">
            Activar verificación
          </Link>
        )}
        <ol className="list-decimal space-y-1 pl-5 mt-3">
          <li>
            Instala en tu celular Google Authenticator, Microsoft Authenticator
            u otra aplicación de códigos (gratis en Play Store o App Store).
          </li>
          <li>
            Pulsa «Activar verificación» y luego «Configurar autenticación»:
            aparece un código QR.
          </li>
          <li>
            En la aplicación, agrega una cuenta y escanea el QR. Si estás en el
            mismo celular, usa la clave manual.
          </li>
          <li>
            Escribe el código de seis dígitos que muestra la aplicación y pulsa
            «Activar verificación».
          </li>
          <li>
            Si pierdes o cambias de celular, pide a un administrador que quite
            la verificación y vuelve a activarla con el celular nuevo.
          </li>
        </ol>
      </section>
    </>
  );
}
