import Link from "next/link";
import Image from "next/image";
import { session } from "@/lib/sistema/auth";
import { redirect } from "next/navigation";
import { LoginForm } from "./login-form";
import { LimpiarAppMecanico } from "../app-mecanico";
import { BarChart3, Boxes, FileCheck2, Wrench } from "lucide-react";

const modulos = [
  [Wrench, "Órdenes de trabajo, actas y control de calidad"],
  [FileCheck2, "Cotizaciones, ventas y comprobantes"],
  [Boxes, "Inventario, compras y proveedores"],
  [BarChart3, "Caja, bancos y resultados del negocio"],
] as const;

function Marca({ className = "" }: { className?: string }) {
  return (
    <div className={`erp-brand ${className}`}>
      <Image src="/media/logo-sefting.webp" alt="" width={44} height={44} />
      <span>
        SEFTING
        <small>Gestión del taller</small>
      </span>
    </div>
  );
}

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
    <main className="erp-acceso">
      <LimpiarAppMecanico />
      <aside className="erp-acceso-marca">
        <Marca />
        <div>
          <h2>Todo el taller en un solo sistema</h2>
          <ul>
            {modulos.map(([Icono, texto]) => (
              <li key={texto}>
                <Icono size={20} aria-hidden="true" />
                {texto}
              </li>
            ))}
          </ul>
        </div>
        <p>Sefting E.I.R.L. · Huancayo, Perú</p>
      </aside>
      <div className="erp-auth">
        <Marca className="erp-acceso-movil" />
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
              No se pudo iniciar sesión. Verifica tus datos e inténtalo de
              nuevo.
            </p>
          )}
          <LoginForm disabled={!configured} />
          <Link href="/sistema/recuperar">Recuperar contraseña</Link>
        </section>
      </div>
    </main>
  );
}
