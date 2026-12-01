import Link from "next/link";
import { recover, verifyRecovery } from "../actions";
export default async function Recover({
  searchParams,
}: {
  searchParams: Promise<{
    token_hash?: string;
    type?: string;
    enviado?: string;
    error?: string;
  }>;
}) {
  const params = await searchParams;
  const token = params.token_hash?.length && params.token_hash.length <= 2048;
  return (
    <main className="erp-auth">
      <section className="erp-panel erp-auth-card">
        <h1>{token ? "Confirma el acceso" : "Recuperar contraseña"}</h1>
        {params.error && (
          <p role="alert" className="erp-notice">
            El enlace no es válido o venció.
          </p>
        )}
        {params.enviado && (
          <p role="status">
            Si existe una cuenta asociada, recibirás un correo con los pasos.
          </p>
        )}
        {token ? (
          <form action={verifyRecovery} className="erp-form">
            <input type="hidden" name="token_hash" value={params.token_hash} />
            <input
              type="hidden"
              name="type"
              value={params.type ?? "recovery"}
            />
            <button className="btn">Continuar</button>
          </form>
        ) : (
          <form action={recover} className="erp-form">
            <label>
              Correo electrónico
              <input type="email" name="email" autoComplete="email" required />
            </label>
            <button className="btn">Enviar enlace</button>
          </form>
        )}
        <Link href="/sistema/login">Volver al inicio de sesión</Link>
      </section>
    </main>
  );
}
