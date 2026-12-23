import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import { diaLima } from "@/lib/sistema/cxc";
import { LectorXml } from "./lector";

/** PT-37.1: registrar la factura de un proveedor desde su XML. */
export default async function FacturaXml() {
  const { client } = await requireAccess(true);
  const { data, error } = await client
    .from("proveedores_erp")
    .select("id,nombre")
    .order("nombre")
    .order("id");
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">CUENTAS POR PAGAR</p>
          <h1>Leer factura XML</h1>
          <p className="erp-muted">
            Sube el XML que te envió el proveedor y el sistema completa los
            datos. El archivo no se guarda.
          </p>
        </div>
        <Link className="btn btn-outline" href="/sistema/cxp">
          Cuentas por pagar
        </Link>
      </header>
      {error ? (
        <p className="erp-notice" role="alert">
          No se pudieron cargar los proveedores. Recarga la página.
        </p>
      ) : (
        <LectorXml
          hoy={diaLima(new Date())}
          solicitud={randomUUID()}
          proveedores={data}
        />
      )}
    </>
  );
}
