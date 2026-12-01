import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { menu } from "@/lib/sistema/menu";
export default async function Modulo({
  params,
}: {
  params: Promise<{ modulo: string }>;
}) {
  const { profile } = await requireAccess();
  const { modulo } = await params;
  const item = menu.find(([id]) => id === modulo);
  if (
    !item ||
    (profile.rol === "mecanico" && modulo !== "taller") ||
    (modulo === "config" && profile.rol !== "admin")
  )
    notFound();
  return (
    <>
      <p className="erp-label">{item[2]}</p>
      <h1>{item[1]}</h1>
      <section className="erp-panel erp-card">
        <p>Este módulo aún no está habilitado.</p>
      </section>
    </>
  );
}
