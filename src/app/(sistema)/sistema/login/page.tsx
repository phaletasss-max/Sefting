import Link from "next/link";
import Image from "next/image";
import { session } from "@/lib/sistema/auth";
import { redirect } from "next/navigation";
import { LoginForm } from "./login-form";
import { LimpiarAppMecanico } from "../app-mecanico";

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (await session()) redirect("/sistema");
  const { error } = await searchParams;
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
  return (
    <main className="erp-auth">
      <LimpiarAppMecanico />
      <div className="erp-auth-brand">
        <Image src="/media/logo-sefting.webp" alt="" width={64} height={64} />
        <span>SEFTING</span>
      </div>
      <section className="erp-panel erp-auth-card">
        <p className="erp-label">ACCESO INTERNO</p>
        <h1>Ingresa al sistema</h1>
        <p className="erp-muted">
          Usa la cuenta asignada por tu administrador.
        </p>
        {!configured && (
          <p role="status" className="erp-notice">
            El acceso está temporalmente inactivo.
          </p>
        )}
        {error && (
          <p role="alert" className="erp-notice">
            No se pudo iniciar sesión. Verifica tus datos e inténtalo de nuevo.
          </p>
        )}
        <LoginForm disabled={!configured} />
        <Link href="/sistema/recuperar">Recuperar contraseña</Link>
      </section>
    </main>
  );
}
