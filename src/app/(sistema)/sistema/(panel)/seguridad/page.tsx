import Link from "next/link";
import { FilaEditable } from "@/components/sistema/desplegable";
import { requireAccess, type Profile } from "@/lib/sistema/auth";
import { roles } from "@/lib/sistema/schema";
import { editProfile, inviteProfile } from "../../actions";
import { AccionesCuenta, CrearUsuario } from "./cuentas";

type Site = { id: string; nombre: string };
function Fields({ profile, sites }: { profile?: Profile; sites: Site[] }) {
  return (
    <>
      <label>
        Nombre
        <input
          name="nombre"
          required
          maxLength={120}
          defaultValue={profile?.nombre}
        />
      </label>
      <label>
        Rol
        <select name="rol" defaultValue={profile?.rol ?? "vendedor"}>
          {roles.map((rol) => (
            <option key={rol}>{rol}</option>
          ))}
        </select>
      </label>
      <label>
        Sede
        <select name="sede_id" defaultValue={profile?.sede_id ?? ""}>
          <option value="">Sin asignar</option>
          {sites.map((s) => (
            <option value={s.id} key={s.id}>
              {s.nombre}
            </option>
          ))}
        </select>
      </label>
      <label>
        Descuento máximo (%)
        <input
          name="max_descuento"
          type="number"
          min={0}
          max={100}
          step=".01"
          required
          defaultValue={profile?.max_descuento ?? 0}
        />
      </label>
      <label className="erp-check">
        <input
          name="activo"
          type="checkbox"
          defaultChecked={profile?.activo ?? true}
        />{" "}
        Cuenta activa
      </label>
    </>
  );
}
export default async function Users({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { client, user } = await requireAccess(true);
  const [profiles, sites, audit, params] = await Promise.all([
    client.from("perfiles").select("*").order("nombre").limit(100),
    client.from("sedes").select("id,nombre").order("nombre"),
    client
      .from("auditoria")
      .select("id,tabla,operacion,fecha,despues")
      .order("fecha", { ascending: false })
      .limit(20),
    searchParams,
  ]);
  const date = new Intl.DateTimeFormat("es-PE", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Lima",
  });
  return (
    <>
      <p className="erp-label">SISTEMA</p>
      <h1>Seguridad y auditoría</h1>
      <Link className="underline" href="/sistema/seguridad/permisos">
        Permisos por acción
      </Link>
      {(params.error || profiles.error || sites.error || audit.error) && (
        <p role="alert" className="erp-notice">
          No se pudo completar la operación.
        </p>
      )}
      <section className="erp-panel erp-card">
        <h2>Crear usuario</h2>
        <p className="erp-muted">
          La cuenta se crea con una contraseña temporal que entregas en persona.
          Al entrar, la persona elige su propia contraseña; los administradores
          además activan la verificación en dos pasos. El correo solo sirve para
          entrar: no se envía nada.
        </p>
        <CrearUsuario>
          <Fields sites={sites.data ?? []} />
        </CrearUsuario>
        <details className="mt-4">
          <summary>
            Invitar por correo (solo con servidor de correo propio)
          </summary>
          <p className="erp-muted">
            Sin un servidor de correo propio en Supabase (Authentication →
            Emails → SMTP Settings), la invitación solo llega a los miembros del
            equipo del proyecto en Supabase.
          </p>
          <form action={inviteProfile} className="erp-form erp-fields">
            <label>
              Correo electrónico
              <input type="email" name="email" required />
            </label>
            <Fields sites={sites.data ?? []} />
            <button className="btn">Enviar invitación</button>
          </form>
        </details>
      </section>
      <section className="erp-panel erp-card">
        <h2>Usuarios</h2>
        <ul className="erp-filas">
          {(profiles.data ?? []).map((profile) => (
            <li key={profile.id}>
              <FilaEditable
                etiqueta={profile.id === user.id ? "Ver" : "Editar"}
                datos={
                  <>
                    <span className="font-semibold">{profile.nombre}</span>
                    {" · "}
                    {profile.rol} · {profile.activo ? "Activo" : "Inactivo"}
                    {profile.id === user.id && " · Tu cuenta"}
                  </>
                }
              >
                {profile.id === user.id ? (
                  <p>
                    Tu cuenta actual se mantiene activa. Tu contraseña y tu
                    verificación en dos pasos están en{" "}
                    <Link className="underline" href="/sistema/cuenta">
                      Mi cuenta
                    </Link>
                    .
                  </p>
                ) : (
                  <>
                    <form className="erp-form erp-fields" action={editProfile}>
                      <input type="hidden" name="id" value={profile.id} />
                      <Fields profile={profile} sites={sites.data ?? []} />
                      <button className="btn">Guardar cambios</button>
                    </form>
                    <AccionesCuenta id={profile.id} nombre={profile.nombre} />
                  </>
                )}
              </FilaEditable>
            </li>
          ))}
        </ul>
      </section>
      <section className="erp-panel erp-card">
        <h2>Actividad reciente</h2>
        {audit.data?.length ? (
          <ul>
            {audit.data.map((entry) => (
              <li key={entry.id}>
                {date.format(new Date(entry.fecha))} ·{" "}
                {entry.operacion === "DENEGADO"
                  ? `Acceso denegado: ${entry.despues?.descripcion ?? entry.despues?.accion} (${entry.despues?.rol})`
                  : entry.operacion === "CUENTA"
                    ? `Cuenta: ${entry.despues?.descripcion}`
                    : `${entry.tabla} · ${entry.operacion}`}
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin cambios registrados.</p>
        )}
      </section>
    </>
  );
}
