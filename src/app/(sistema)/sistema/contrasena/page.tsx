import { session } from "@/lib/sistema/auth";
import { redirect } from "next/navigation";
import { changePassword, logout } from "../actions";
export default async function Password({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (!(await session())) redirect("/sistema/login");
  const { error } = await searchParams;
  return (
    <main className="erp-auth">
      <section className="erp-panel erp-auth-card">
        <h1>Elige una contraseña nueva</h1>
        <p className="erp-muted">
          Usa al menos 14 caracteres. Se comprueba que la contraseña no figure
          en filtraciones conocidas.
        </p>
        {error && (
          <p role="alert" className="erp-notice">
            No se pudo guardar la contraseña. Revisa que coincidan e intenta con
            otra.
          </p>
        )}
        <form className="erp-form" action={changePassword}>
          <label>
            Contraseña nueva
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={14}
              maxLength={256}
              required
            />
          </label>
          <label>
            Confirma la contraseña
            <input
              name="confirmacion"
              type="password"
              autoComplete="new-password"
              minLength={14}
              maxLength={256}
              required
            />
          </label>
          <button className="btn">Guardar contraseña</button>
        </form>
        <form action={logout}>
          <button className="btn btn-outline">Cerrar sesión</button>
        </form>
      </section>
    </main>
  );
}
