import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
export default async function Supplies() {
  const { profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  return (
    <>
      <p className="erp-label">LOGÍSTICA Y STOCK</p>
      <h1>Repuestos e insumos</h1>
      <section className="erp-panel erp-card">
        <h2>Buscar piezas para el taller</h2>
        <form
          className="erp-form erp-fields"
          action="/sistema/buscar"
          method="get"
        >
          <label>
            Nombre o marca
            <input
              name="q"
              type="search"
              minLength={2}
              maxLength={80}
              required
            />
          </label>
          <button className="btn">Consultar</button>
        </form>
      </section>
    </>
  );
}
