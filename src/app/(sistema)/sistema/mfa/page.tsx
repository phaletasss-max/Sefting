import { session } from "@/lib/sistema/auth";
import { redirect } from "next/navigation";
import { verifyTotp, logout } from "../actions";
import { Enroll } from "./enroll";
export default async function Mfa({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const state = await session();
  if (!state) redirect("/sistema/login");
  if (state.profile.debe_cambiar_password) redirect("/sistema/contrasena");
  if (state.aal === "aal2") redirect("/sistema");
  const [factors, params] = await Promise.all([
    state.client.auth.mfa.listFactors(),
    searchParams,
  ]);
  const factor = factors.data?.totp[0];
  return (
    <main className="erp-auth">
      <section className="erp-panel erp-auth-card">
        <h1>Verificación en dos pasos</h1>
        {params.error && (
          <p role="alert" className="erp-notice">
            No se verificó el código. Intenta nuevamente.
          </p>
        )}
        {factor ? (
          <form className="erp-form" action={verifyTotp}>
            <input type="hidden" name="factor" value={factor.id} />
            <label>
              Código de tu aplicación
              <input
                name="codigo"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                required
              />
            </label>
            <button className="btn">Verificar</button>
          </form>
        ) : (
          <Enroll />
        )}
        <form action={logout}>
          <button className="btn btn-outline">Cerrar sesión</button>
        </form>
      </section>
    </main>
  );
}
