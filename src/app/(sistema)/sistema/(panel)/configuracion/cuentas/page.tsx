import Link from "next/link";
import { z } from "zod";
import { Desplegable, FilaEditable } from "@/components/sistema/desplegable";
import { revisarClaveServicio } from "@/lib/sistema/admin";
import { requireAccess } from "@/lib/sistema/auth";
import { palabrasBusqueda } from "@/lib/sistema/busqueda";
import { mensajesClave } from "@/lib/sistema/clave-servicio";
import { nombresRol, roles } from "@/lib/sistema/schema";
import {
  AccionesCuenta,
  AnularInvitacion,
  CrearInvitacion,
  CrearUsuario,
  EditarCuenta,
} from "./formularios";

const cuentasSchema = z.array(
  z.object({
    id: z.string(),
    nombre: z.string(),
    rol: z.enum(roles),
    sede_id: z.string().nullable(),
    activo: z.boolean(),
    max_descuento: z.coerce.number(),
    telefono: z.string().nullable(),
    es_raiz: z.boolean(),
    exige_2fa: z.boolean(),
    debe_cambiar_password: z.boolean(),
    correo: z.string().nullable(),
    ultimo_ingreso: z.string().nullable(),
    tiene_2fa: z.boolean(),
  }),
);
type Cuenta = z.infer<typeof cuentasSchema>[number];
type Sede = { id: string; nombre: string };

const fecha = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Lima",
});

function Permisos({ cuenta, sedes }: { cuenta?: Cuenta; sedes: Sede[] }) {
  return (
    <>
      <label>
        Rol
        <select name="rol" defaultValue={cuenta?.rol ?? "vendedor"}>
          {roles.map((rol) => (
            <option key={rol} value={rol}>
              {nombresRol[rol]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Sede
        <select name="sede_id" defaultValue={cuenta?.sede_id ?? ""}>
          <option value="">Sin asignar</option>
          {sedes.map((s) => (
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
          defaultValue={cuenta?.max_descuento ?? 0}
        />
      </label>
      <label className="erp-fila-completa">
        <input
          name="exige_2fa"
          type="checkbox"
          defaultChecked={cuenta?.exige_2fa ?? true}
        />
        Exigir Google Authenticator (siempre obligatorio para administradores)
      </label>
    </>
  );
}

function Perfil({ cuenta, sedes }: { cuenta?: Cuenta; sedes: Sede[] }) {
  return (
    <>
      <label>
        Nombre y apellido
        <input
          name="nombre"
          required
          minLength={2}
          maxLength={120}
          defaultValue={cuenta?.nombre}
        />
      </label>
      <label>
        Teléfono
        <input
          name="telefono"
          type="tel"
          maxLength={20}
          defaultValue={cuenta?.telefono ?? ""}
        />
      </label>
      <Permisos cuenta={cuenta} sedes={sedes} />
      <label className="erp-fila-completa">
        <input
          name="activo"
          type="checkbox"
          defaultChecked={cuenta?.activo ?? true}
        />
        Cuenta activa (sin marcar, la persona ya no puede entrar)
      </label>
    </>
  );
}

function situacion(i: {
  usada: string | null;
  revocada: string | null;
  vence: string;
}) {
  if (i.usada) return ["Usada", "ok"] as const;
  if (i.revocada) return ["Anulada", undefined] as const;
  if (new Date(i.vence) <= new Date()) return ["Vencida", undefined] as const;
  return ["Disponible", "aviso"] as const;
}

/** PT-11.7: el administrador principal invita y administra las cuentas del sistema. */
export default async function Cuentas({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client, profile } = await requireAccess(true);
  const encabezado = (
    <header className="erp-section-header">
      <div>
        <p className="erp-label">CONFIGURACIÓN</p>
        <h1>Cuentas y accesos</h1>
        <p className="erp-muted">
          Quién entra al sistema, con qué rol y cómo protege su cuenta.
        </p>
      </div>
      <nav className="erp-barra" aria-label="Opciones de cuentas">
        <Link className="btn btn-outline" href="/sistema/seguridad/permisos">
          Qué puede hacer cada rol
        </Link>
        <Link className="btn btn-outline" href="/sistema/configuracion">
          Volver a configuración
        </Link>
      </nav>
    </header>
  );
  if (!profile.es_raiz)
    return (
      <>
        {encabezado}
        <p className="erp-notice" role="status">
          Solo el administrador principal crea y administra cuentas. Tu
          contraseña y tu verificación están en{" "}
          <Link className="underline" href="/sistema/cuenta">
            Mi cuenta
          </Link>
          .
        </p>
      </>
    );

  const params = await searchParams;
  const uno = (k: string) => (typeof params[k] === "string" ? params[k] : "");
  const buscar = uno("buscar").slice(0, 80);
  const rol = z.enum(roles).safeParse(uno("rol")).data ?? "";
  const estado = ["activas", "inactivas"].includes(uno("estado"))
    ? uno("estado")
    : "";
  const [cuentas, sedes, invitaciones, clave] = await Promise.all([
    client.rpc("cuentas_sistema_erp"),
    client.from("sedes").select("id,nombre").eq("activo", true).order("nombre"),
    client
      .from("invitaciones_cuenta_erp")
      .select(
        "id,nota,correo,rol,exige_2fa,vence,creada,usada,usada_por,revocada",
      )
      .order("creada", { ascending: false })
      .limit(20),
    revisarClaveServicio(),
  ]);
  const todas = cuentasSchema.safeParse(cuentas.data).data;
  if (cuentas.error || !todas || sedes.error || invitaciones.error)
    return (
      <>
        {encabezado}
        <p className="erp-notice" role="alert">
          No se pudieron consultar las cuentas. Vuelve a intentar.
        </p>
      </>
    );
  const palabras = palabrasBusqueda(buscar);
  const filas = todas.filter((c) => {
    const texto = palabrasBusqueda(c.nombre)
      .concat(c.correo ?? "", (c.telefono ?? "").replace(/\D/g, ""))
      .join(" ");
    return (
      palabras.every((p) => texto.includes(p)) &&
      (!rol || c.rol === rol) &&
      (!estado || c.activo === (estado === "activas"))
    );
  });
  const nombres = new Map(todas.map((c) => [c.id, c.nombre]));

  return (
    <>
      {encabezado}
      <section className="erp-panel erp-card">
        <h2>Crear cuenta</h2>
        <p className="erp-muted">
          Crea un enlace de un solo uso y envíaselo a la persona. Ella escribe
          su Gmail, nombre, apellido, teléfono y contraseña; el rol y los
          permisos son los que eliges aquí.
        </p>
        {clave ? (
          <div className="erp-notice" role="alert">
            <p>
              <strong>Todavía no se pueden crear cuentas.</strong>{" "}
              {mensajesClave[clave]}
            </p>
            <ol className="mt-2 list-decimal pl-5">
              <li>
                En Supabase: Project Settings → API Keys. Copia la clave secreta
                con su botón de copiar, sin seleccionarla con el mouse.
              </li>
              <li>
                En Vercel: Settings → Environment Variables →
                SUPABASE_SERVICE_ROLE_KEY → Edit. Borra el valor, pega la clave
                y guarda.
              </li>
              <li>
                En Vercel: Deployments → el último → Redeploy. Luego vuelve a
                abrir esta página.
              </li>
            </ol>
            <p>No envíes esa clave por chat ni por correo.</p>
          </div>
        ) : (
          <>
            <CrearInvitacion>
              <Permisos sedes={sedes.data} />
            </CrearInvitacion>
            <div className="mt-4">
              <Desplegable etiqueta="Crear la cuenta yo mismo">
                <p className="erp-muted">
                  Para quien no puede abrir un enlace. Se crea con una
                  contraseña temporal que entregas en persona y que deberá
                  cambiar al entrar.
                </p>
                <CrearUsuario>
                  <Perfil sedes={sedes.data} />
                </CrearUsuario>
              </Desplegable>
            </div>
          </>
        )}
      </section>

      <section className="erp-panel erp-card">
        <h2>Enlaces creados</h2>
        {invitaciones.data.length ? (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th scope="col">Para</th>
                  <th scope="col">Rol</th>
                  <th scope="col">Vence</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Acción</th>
                </tr>
              </thead>
              <tbody>
                {invitaciones.data.map((i) => {
                  const [texto, tono] = situacion(i);
                  return (
                    <tr key={i.id}>
                      <th scope="row">
                        {i.nota ?? i.correo ?? "Sin indicar"}
                        {i.nota && i.correo && (
                          <p className="erp-muted text-sm">{i.correo}</p>
                        )}
                      </th>
                      <td>{nombresRol[i.rol as keyof typeof nombresRol]}</td>
                      <td className="whitespace-nowrap">
                        {fecha.format(new Date(i.vence))}
                      </td>
                      <td>
                        <span className="erp-estado" data-tono={tono}>
                          {texto}
                        </span>
                        {i.usada_por && (
                          <p className="erp-muted text-sm">
                            {nombres.get(i.usada_por)}
                          </p>
                        )}
                      </td>
                      <td>
                        {texto === "Disponible" ? (
                          <AnularInvitacion id={i.id} />
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Todavía no has creado enlaces.</p>
        )}
      </section>

      <section className="erp-panel erp-card">
        <h2>Cuentas</h2>
        <form method="get" className="erp-form">
          <div className="flex flex-wrap items-end gap-3">
            <label>
              Nombre, correo o teléfono
              <input
                type="search"
                name="buscar"
                maxLength={80}
                defaultValue={buscar}
              />
            </label>
            <label>
              Rol
              <select name="rol" defaultValue={rol}>
                <option value="">Todos</option>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {nombresRol[r]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Estado
              <select name="estado" defaultValue={estado}>
                <option value="">Todas</option>
                <option value="activas">Activas</option>
                <option value="inactivas">Inactivas</option>
              </select>
            </label>
            <button className="btn btn-outline">Filtrar</button>
            {(buscar || rol || estado) && (
              <Link className="underline" href="/sistema/configuracion/cuentas">
                Limpiar
              </Link>
            )}
          </div>
        </form>
        <p className="erp-muted text-sm mt-3">
          {filas.length} de {todas.length} cuentas
        </p>
        <ul className="erp-filas">
          {filas.map((c) => (
            <li key={c.id}>
              <FilaEditable
                etiqueta={c.es_raiz ? "Ver" : "Administrar"}
                datos={
                  <>
                    <span className="font-semibold">{c.nombre}</span>
                    {" · "}
                    {c.es_raiz ? "Administrador principal" : nombresRol[c.rol]}
                    {" · "}
                    {c.activo ? "Activa" : "Inactiva"}
                    {" · Google Authenticator: "}
                    {c.tiene_2fa
                      ? "activo"
                      : c.exige_2fa
                        ? "por configurar"
                        : "no usa"}
                  </>
                }
              >
                <p className="erp-muted text-sm break-all">
                  {c.correo ?? "Sin correo"}
                  {" · "}
                  {c.ultimo_ingreso
                    ? `Último ingreso: ${fecha.format(new Date(c.ultimo_ingreso))}`
                    : "Todavía no ha ingresado"}
                  {c.debe_cambiar_password &&
                    " · Tiene una contraseña temporal por cambiar"}
                </p>
                {c.es_raiz ? (
                  <p>
                    Es tu cuenta. No se puede desactivar ni cambiar de rol. Tu
                    contraseña y tu verificación están en{" "}
                    <Link className="underline" href="/sistema/cuenta">
                      Mi cuenta
                    </Link>
                    .
                  </p>
                ) : (
                  <>
                    <EditarCuenta id={c.id}>
                      <Perfil cuenta={c} sedes={sedes.data} />
                    </EditarCuenta>
                    <AccionesCuenta id={c.id} nombre={c.nombre} />
                  </>
                )}
              </FilaEditable>
            </li>
          ))}
        </ul>
        {!filas.length && <p>Ninguna cuenta coincide con los filtros.</p>}
      </section>
    </>
  );
}
