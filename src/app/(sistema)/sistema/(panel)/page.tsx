import Link from "next/link";
import { Boxes, ShieldCheck } from "lucide-react";
import { requireAccess } from "@/lib/sistema/auth";
export default async function Dashboard() {
  const { profile } = await requireAccess();
  return (
    <>
      <p className="erp-label">PANEL INTERNO</p>
      <h1>Dashboard</h1>
      <p className="erp-muted">
        Consulta las herramientas disponibles para tu perfil.
      </p>
      <div className="erp-grid">
        {profile.rol !== "mecanico" && (
          <Link className="erp-panel erp-card" href="/sistema/buscar">
            <Boxes size={21} />
            <h2>Consultar repuestos e insumos</h2>
            <p className="erp-muted">
              Busca piezas del inventario del taller por nombre o marca.
            </p>
          </Link>
        )}
        {profile.rol === "admin" && (
          <Link className="erp-panel erp-card" href="/sistema/seguridad">
            <ShieldCheck size={21} />
            <h2>Seguridad y auditoría</h2>
            <p className="erp-muted">
              Gestiona usuarios y revisa cambios de acceso.
            </p>
          </Link>
        )}
      </div>
    </>
  );
}
