import Link from "next/link";
import {
  ArrowRight,
  Boxes,
  ClipboardList,
  ShieldCheck,
  UsersRound,
  Wrench,
} from "lucide-react";
import { requireAccess } from "@/lib/sistema/auth";
import { Resultados } from "./resultados";
import { ResumenErp } from "./resumen-erp";
import { VentasIndicadores } from "./ventas-indicadores";

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string; resultado?: string; vista?: string }>;
}) {
  const { client, profile } = await requireAccess();
  const filtros = await searchParams;
  const vista = filtros.vista === "ruc" ? "ruc" : "demo";
  const finanzas = profile.rol === "admin" || profile.rol === "caja";
  const modules = [
    {
      href: "/sistema/taller",
      title:
        profile.rol === "mecanico"
          ? "Mis órdenes de trabajo"
          : "Taller y vehículos",
      copy: "Revisa el estado de los trabajos y las visitas del taller.",
      icon: Wrench,
      visible: true,
    },
    {
      href: "/sistema/clientes",
      title: "Clientes",
      copy: "Consulta propietarios y los vehículos asociados a cada cuenta.",
      icon: UsersRound,
      visible: profile.rol !== "mecanico",
    },
    {
      href: "/sistema/cotizaciones",
      title: "Cotizaciones de servicio",
      copy: "Revisa las propuestas registradas desde las visitas.",
      icon: ClipboardList,
      visible: profile.rol !== "mecanico",
    },
    {
      href: "/sistema/inventario",
      title: "Existencias del taller",
      copy: "Consulta los repuestos e insumos disponibles para el trabajo.",
      icon: Boxes,
      visible: profile.rol !== "mecanico",
    },
    {
      href: "/sistema/seguridad",
      title: "Seguridad y auditoría",
      copy: "Gestiona perfiles y revisa los cambios de acceso.",
      icon: ShieldCheck,
      visible: profile.rol === "admin",
    },
  ];
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">PANEL INTERNO</p>
          <h1>Dashboard</h1>
          <p className="erp-muted">
            Accede a las herramientas de trabajo de Sefting.
          </p>
        </div>
      </header>
      {finanzas && (
        <ResumenErp
          client={client}
          vista={vista}
          admin={profile.rol === "admin"}
        />
      )}
      {profile.rol === "vendedor" && <VentasIndicadores client={client} />}
      <Resultados mes={filtros.mes} resultado={filtros.resultado} />
      <div className="erp-workspace-grid">
        {modules
          .filter((module) => module.visible)
          .map(({ href, title, copy, icon: Icon }) => (
            <Link
              href={href}
              key={href}
              className="erp-panel erp-workspace-link"
            >
              <span className="erp-feature-icon">
                <Icon size={20} aria-hidden="true" />
              </span>
              <div>
                <h2>{title}</h2>
                <p className="erp-muted text-sm">{copy}</p>
              </div>
              <ArrowRight
                className="erp-workspace-arrow"
                size={18}
                aria-hidden="true"
              />
            </Link>
          ))}
      </div>
    </>
  );
}
