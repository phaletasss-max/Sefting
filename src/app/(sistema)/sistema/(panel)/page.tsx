import Link from "next/link";
import {
  ArrowRight,
  Boxes,
  ClipboardList,
  FileCheck2,
  PackageSearch,
  Plus,
  ReceiptText,
  ShieldCheck,
  ShoppingCart,
  UsersRound,
  Wallet,
  Wrench,
} from "lucide-react";
import { requireAccess } from "@/lib/sistema/auth";
import { anioActualLima, anioElegido } from "@/lib/sistema/dashboard";
import { Resultados } from "./resultados";
import { ResumenErp } from "./resumen-erp";
import { SeguimientoCotizaciones } from "./seguimiento-cotizaciones";
import { StockCritico } from "./stock-critico";
import { UtilidadBruta } from "./utilidad-bruta";
import { VentasIndicadores } from "./ventas-indicadores";
import { AlertasFiscales } from "./alertas-fiscales";

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{
    mes?: string;
    resultado?: string;
    vista?: string;
    anio?: string;
    mesCotizacion?: string;
    vendedorCotizacion?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  const filtros = await searchParams;
  const vista = filtros.vista === "ruc" ? "ruc" : "demo";
  const anio = anioElegido(filtros.anio, anioActualLima());
  const finanzas = profile.rol === "admin" || profile.rol === "caja";
  const comercial = profile.rol !== "mecanico";
  const modules = [
    {
      href: "/sistema/ventas",
      title: "Ventas",
      copy: "Registra ventas de taller y mostrador, cobros y comprobantes.",
      icon: ReceiptText,
      visible: comercial,
    },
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
      visible: comercial,
    },
    {
      href: "/sistema/cotizaciones",
      title: "Cotizaciones de servicio",
      copy: "Revisa las propuestas registradas desde las visitas.",
      icon: ClipboardList,
      visible: comercial,
    },
    {
      href: "/sistema/productos",
      title: "Productos y servicios",
      copy: "Da de alta y corrige repuestos, insumos y servicios con su precio.",
      icon: PackageSearch,
      visible: comercial,
    },
    {
      href: "/sistema/inventario",
      title: "Existencias del taller",
      copy: "Consulta los repuestos e insumos disponibles para el trabajo.",
      icon: Boxes,
      visible: comercial,
    },
    {
      href: "/sistema/compras",
      title: "Compras y proveedores",
      copy: "Emite órdenes de compra, recibe mercadería y paga a proveedores.",
      icon: ShoppingCart,
      visible: profile.rol === "admin",
    },
    {
      href: "/sistema/caja",
      title: "Caja y tesorería",
      copy: "Abre y cierra turnos, y revisa el efectivo esperado.",
      icon: Wallet,
      visible: finanzas,
    },
    {
      href: "/sistema/facturacion",
      title: "Facturación de servicios",
      copy: "Constancias internas, borradores de comprobantes y conexión SUNAT.",
      icon: FileCheck2,
      visible: finanzas,
    },
    {
      href: "/sistema/seguridad",
      title: "Seguridad y auditoría",
      copy: "Gestiona perfiles y revisa los cambios de acceso.",
      icon: ShieldCheck,
      visible: profile.rol === "admin",
    },
  ];
  const hoy = new Intl.DateTimeFormat("es-PE", {
    timeZone: "America/Lima",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-muted first-letter:uppercase">{hoy}</p>
          <h1>Hola, {profile.nombre.trim().split(/\s+/)[0]}</h1>
        </div>
        {["admin", "vendedor"].includes(profile.rol) && (
          <nav className="erp-barra" aria-label="Acciones rápidas">
            <Link
              className="btn btn-outline"
              href="/sistema/taller?registro=1#registro-vehiculo"
            >
              <Plus size={16} aria-hidden="true" /> Registrar vehículo
            </Link>
            <Link
              className="btn btn-outline"
              href="/sistema/cotizaciones/nueva"
            >
              <Plus size={16} aria-hidden="true" /> Cotización
            </Link>
            <Link className="btn" href="/sistema/ventas/mostrador">
              <Plus size={16} aria-hidden="true" /> Nueva venta
            </Link>
          </nav>
        )}
      </header>
      {finanzas && (
        <ResumenErp
          client={client}
          vista={vista}
          anio={anio}
          admin={profile.rol === "admin"}
          mesCotizacion={filtros.mesCotizacion}
          vendedorCotizacion={filtros.vendedorCotizacion}
        />
      )}
      {profile.rol === "admin" && <AlertasFiscales client={client} />}
      {profile.rol === "vendedor" && <VentasIndicadores client={client} />}
      {profile.rol === "admin" && (
        <UtilidadBruta client={client} vista={vista} anio={anio} />
      )}
      {["admin", "vendedor", "caja"].includes(profile.rol) && (
        <SeguimientoCotizaciones
          client={client}
          anio={anio}
          vista={vista}
          mes={filtros.mesCotizacion}
          vendedor={filtros.vendedorCotizacion}
        />
      )}
      {comercial && <StockCritico client={client} />}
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
