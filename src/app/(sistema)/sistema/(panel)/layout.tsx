import { PanelLink } from "./panel-link";
import { MobileNav } from "../mobile-nav";
import Link from "next/link";
import Image from "next/image";
import { FormEventTheme } from "../theme";
import { menu, modulosAlmacen, modulosHabilitados } from "@/lib/sistema/menu";
import { requireAccess } from "@/lib/sistema/auth";
import { logout } from "../actions";
import { Search, LogOut } from "lucide-react";
import { AppMecanico } from "../app-mecanico";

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
          <Image src="/media/logo-sefting.webp" alt="" width={32} height={32} />
          SEFTING
        </Link>
        <MobileNav>
          <nav aria-label="Módulos del sistema">
            {groups.map((group) => {
              const items = menu.filter(
                ([id, , section]) =>
                  section === group &&
                  modulosHabilitados.has(id) &&
                  (!["facturacion", "caja", "cxp"].includes(id) ||
                    ["admin", "caja"].includes(profile.rol)) &&
                  (profile.rol === "admin" ||
                    (profile.rol === "almacen" && id === "compras") ||
                    ![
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
                    {items.map(([id, label]) => (
                      <PanelLink
                        key={id}
                        href={
                          id === "dashboard" ? "/sistema" : "/sistema/" + id
                        }
                      >
                        {label}
                      </PanelLink>
                    ))}
                  </section>
                )
              );
            })}
            <section><h2>Ayuda</h2><Link href="/sistema/cuenta/guia">Guía de trabajo</Link></section>
            {profile.rol !== "almacen" && (
              <section>
                <h2>Nuevos módulos</h2>
                {profile.rol !== "mecanico" && (
                  <Link href="/sistema/taller#vehiculos">Vehículos</Link>
                )}
                <Link href="/sistema/taller#tablero">Taller</Link>
                {profile.rol !== "mecanico" && (
                  <Link href="/sistema/actas">Actas</Link>
                )}
              </section>
            )}
          </nav>
        </MobileNav>
      </aside>
      <div className="erp-body">
        <header className="erp-top">
          {profile.rol !== "mecanico" && profile.rol !== "almacen" && (
            <form className="erp-search" action="/sistema/buscar" method="get">
              <Search size={18} aria-hidden="true" />
              <input
                aria-label="Buscar en el sistema"
                name="q"
                minLength={2}
                maxLength={80}
                placeholder="Placa, cliente o repuesto"
              />
            </form>
          )}
          <div className="erp-account">
            <Link href="/sistema/cuenta" title="Mi cuenta">
              {profile.nombre}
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
