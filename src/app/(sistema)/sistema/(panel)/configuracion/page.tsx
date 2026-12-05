import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";

const secciones = [
  {
    href: "/sistema/configuracion/empresa",
    titulo: "Datos de la empresa y logo",
    detalle:
      "Razón social, RUC, dirección, teléfonos, cuentas bancarias y el logo de todos los PDF.",
  },
];

export default async function Configuracion() {
  await requireAccess(true);
  return (
    <>
      <p className="erp-label">SISTEMA</p>
      <h1>Configuración</h1>
      <p className="erp-muted">
        Solo el administrador cambia la configuración. Cada cambio queda en la
        auditoría.
      </p>
      <div className="erp-grid">
        {secciones.map((s) => (
          <Link key={s.href} href={s.href} className="erp-card erp-panel">
            <strong>{s.titulo}</strong>
            <p className="erp-muted">{s.detalle}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
