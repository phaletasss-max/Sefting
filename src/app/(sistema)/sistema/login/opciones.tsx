import Link from "next/link";

/** «Ingresar» o «Crear cuenta» (solo con un código de invitación, PT-11.7). */
export function OpcionesAcceso({ registro = false }: { registro?: boolean }) {
  return (
    <nav className="erp-segmentado" aria-label="Acceso">
      <Link href="/sistema/login" aria-current={registro ? undefined : "page"}>
        Ingresar
      </Link>
      <Link
        href="/sistema/registro"
        aria-current={registro ? "page" : undefined}
      >
        Crear cuenta
      </Link>
    </nav>
  );
}
