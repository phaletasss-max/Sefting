import type { ReactNode } from "react";
import { requireAccess } from "@/lib/sistema/auth";

/** Códigos de PostgREST y PostgreSQL cuando la tabla todavía no existe. */
const sinTabla = ["PGRST205", "42P01"];

/** El código puede publicarse antes que su SQL: mientras falte, se avisa. */
export default async function LayoutContabilidad({
  children,
}: {
  children: ReactNode;
}) {
  const { client } = await requireAccess(true);
  const { error } = await client
    .from("cuentas_contables")
    .select("codigo")
    .limit(1);
  if (!error || !sinTabla.includes(error.code)) return children;
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">CONTABILIDAD</p>
          <h1>Contabilidad por activar</h1>
        </div>
      </header>
      <section className="erp-panel erp-card" role="status">
        <p>
          La contabilidad ya está instalada, pero falta activarla en la base de
          datos. El resto del sistema funciona con normalidad.
        </p>
        <p className="erp-muted text-sm mt-3">
          Para activarla, ejecuta en el editor SQL de Supabase el archivo{" "}
          <code>supabase/aplicar-produccion-contabilidad.sql</code> del
          repositorio y recarga esta página.
        </p>
      </section>
    </>
  );
}
