import { PanelLink } from "./panel-link";
import { MobileNav } from "../mobile-nav";
import Link from "next/link";
import Image from "next/image";
import { FormEventTheme } from "../theme";
import { menu, modulosAlmacen, modulosHabilitados } from "@/lib/sistema/menu";
import { requireAccess } from "@/lib/sistema/auth";
import { logout } from "../actions";
import {
  BarChart3,
  BookOpen,
  Boxes,
  Calculator,
  ClipboardList,
  FileCheck2,
  FileSignature,
  Hammer,
  HandCoins,
  Landmark,
  LayoutDashboard,
  ListTodo,
  LogOut,
  PackageSearch,
  ReceiptText,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  UsersRound,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { AppMecanico } from "../app-mecanico";

const iconos: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  pendientes: ListTodo,
  cotizaciones: ClipboardList,
  ventas: ReceiptText,
  clientes: UsersRound,
  taller: Wrench,
  inventario: Boxes,
  productos: PackageSearch,
  servicios: Hammer,
  compras: ShoppingCart,
  cxp: HandCoins,
  facturacion: FileCheck2,
  declaracion: Scale,
  caja: Wallet,
  contabilidad: Calculator,
  reportes: BarChart3,
  seguridad: ShieldCheck,
  regimen: Landmark,
  configuracion: Settings,
};
const nombresRol: Record<string, string> = {
  admin: "Administración",
  vendedor: "Ventas",
  mecanico: "Mecánica",
  caja: "Caja",
  almacen: "Almacén",
};
const iniciales = (nombre: string) =>
  nombre
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((parte) => parte.charAt(0).toUpperCase())
    .join("");

export default async function Panel({
  children,
}: {
  children: React.ReactNode;
}) {
  const { profile } = await requireAccess();
  const groups = [...new Set(menu.map(([, , group]) => group))];
  const mecanico = profile.rol === "mecanico";
  return (
    <div className="erp-shell">
      {/* PT-30.1 · App instalable solo para el mecánico (React lleva el link al <head>). */}
      {mecanico && (
        <>
          <link rel="manifest" href="/sistema/manifest.webmanifest" />
          <meta name="theme-color" content="#a01839" />
        </>
      )}
      <aside className="erp-sidebar">
        <Link href="/sistema" className="erp-brand">
          <Image src="/media/logo-sefting.webp" alt="" width={36} height={36} />
          <span>
            SEFTING
            <small>Gestión del taller</small>
          </span>
        </Link>
        <MobileNav>
          <nav aria-label="Módulos del sistema">
            {groups.map((group) => {
              const items = menu.filter(
                ([id, , section]) =>
                  section === group &&
                  modulosHabilitados.has(id) &&
                  (!["facturacion", "declaracion", "caja", "cxp"].includes(
                    id,
                  ) ||
                    ["admin", "caja"].includes(profile.rol)) &&
                  (profile.rol === "admin" ||
                    (profile.rol === "almacen" && id === "compras") ||
                    ![
                      "contabilidad",
                      "seguridad",
                      "configuracion",
                      "compras",
                      "regimen",
                    ].includes(id)) &&
                  (profile.rol !== "mecanico" ||
                    ["dashboard", "taller"].includes(id)) &&
                  (profile.rol !== "almacen" || modulosAlmacen.has(id)),
              );
              return (
                items.length > 0 && (
                  <section key={group}>
                    <h2>{group}</h2>
                    {items.map(([id, label]) => {
                      const Icono = iconos[id] ?? LayoutDashboard;
                      return (
                        <PanelLink
                          key={id}
                          href={
                            id === "dashboard" ? "/sistema" : "/sistema/" + id
                          }
                        >
                          <Icono size={17} aria-hidden="true" />
                          {label}
                        </PanelLink>
                      );
                    })}
                    {group === "Operación" &&
                      !["mecanico", "almacen"].includes(profile.rol) && (
                        <PanelLink href="/sistema/actas">
                          <FileSignature size={17} aria-hidden="true" />
                          Actas
                        </PanelLink>
                      )}
                  </section>
                )
              );
            })}
            <section>
              <h2>Ayuda</h2>
              <PanelLink href="/sistema/cuenta/guia">
                <BookOpen size={17} aria-hidden="true" />
                Guía de trabajo
              </PanelLink>
            </section>
          </nav>
        </MobileNav>
      </aside>
      <div className="erp-body">
        <header className="erp-top">
          {profile.rol !== "mecanico" && profile.rol !== "almacen" && (
            <form className="erp-search" action="/sistema/buscar" method="get">
              <Search size={16} aria-hidden="true" />
              <input
                aria-label="Buscar en el sistema"
                name="q"
                minLength={2}
                maxLength={80}
                placeholder="Buscar placa, cliente o repuesto"
              />
            </form>
          )}
          <div className="erp-account">
            <Link
              href="/sistema/cuenta"
              title="Mi cuenta"
              aria-label={`Mi cuenta: ${profile.nombre}`}
              className="erp-usuario"
            >
              <span className="erp-avatar" aria-hidden="true">
                {iniciales(profile.nombre)}
              </span>
              <span>
                {profile.nombre}
                <small>{nombresRol[profile.rol] ?? profile.rol}</small>
              </span>
            </Link>
            <FormEventTheme />
            <form action={logout}>
              <button
                className="erp-icon"
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
              >
                <LogOut size={18} />
              </button>
            </form>
          </div>
        </header>
        <main className="erp-main">
          <AppMecanico activa={mecanico} />
          {children}
        </main>
      </div>
    </div>
  );
}
