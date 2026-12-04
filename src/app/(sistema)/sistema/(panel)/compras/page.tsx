import { randomUUID } from "node:crypto";
import Link from "next/link";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { FormularioCompra, FormularioProveedor } from "./formularios";

export default async function Compras({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string; proveedor?: string }>;
}) {
  const { client } = await requireAccess(true);
  const filtros = await searchParams;
  const pagina = z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .catch(1)
    .parse(filtros.pagina);
  const desde = (pagina - 1) * 30;
  const [proveedores, ordenes] = await Promise.all([
    client
      .from("proveedores_erp")
      .select("id,nombre,ruc")
      .order("nombre")
      .order("id"),
    client
      .from("compras_erp")
      .select("id,numero,proveedor_nombre,total,creada_en,recibida_en,anulada")
      .order("creada_en", { ascending: false })
      .order("numero", { ascending: false })
      .range(desde, desde + 30),
  ]);
  const proveedor = proveedores.data?.find(
    (item) => item.id === filtros.proveedor,
  );
  return (
    <>
      <header className="erp-section-header">
        <h1>Compras y proveedores</h1>
        <Link href="/sistema/cxp" className="btn btn-outline">
          Cuentas por pagar
        </Link>
      </header>
      <details className="erp-panel erp-card">
        <summary>Registrar proveedor</summary>
        <FormularioProveedor solicitud={randomUUID()} />
      </details>
      <section id="nueva-orden" className="erp-panel erp-card">
        <h2>Nueva orden de compra</h2>
        {proveedor && (
          <p role="status">Proveedor seleccionado: {proveedor.nombre}.</p>
        )}
        {proveedores.error ? (
          <p role="alert">No se pudieron cargar los proveedores.</p>
        ) : proveedores.data.length ? (
          <FormularioCompra
            key={proveedor?.id ?? "nueva"}
            solicitud={randomUUID()}
            proveedores={proveedores.data.map(({ id, nombre, ruc }) => ({
              id,
              nombre: ruc ? `${nombre} · ${ruc}` : nombre,
            }))}
            proveedorInicial={proveedor?.id ?? ""}
          />
        ) : (
          <p>Registra un proveedor para crear la primera orden.</p>
        )}
      </section>
      <section className="erp-panel erp-card">
        <h2>Órdenes de compra</h2>
        {ordenes.error ? (
          <p role="alert">No se pudieron cargar las órdenes.</p>
        ) : ordenes.data.length ? (
          <ul className="space-y-3">
            {ordenes.data.slice(0, 30).map((orden) => (
              <li key={orden.id}>
                <Link
                  href={`/sistema/compras/${orden.id}`}
                  className="underline font-semibold"
                >
                  OC-{orden.numero} · {orden.proveedor_nombre}
                </Link>
                <p>
                  {dateTime.format(new Date(orden.creada_en))} ·{" "}
                  {sol.format(orden.total)} ·{" "}
                  {orden.anulada
                    ? "Anulada"
                    : orden.recibida_en
                      ? "Recibida"
                      : "Pendiente de recepción"}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin órdenes en esta página.</p>
        )}
        {!ordenes.error && (pagina > 1 || ordenes.data.length > 30) && (
          <nav
            aria-label="Páginas de órdenes"
            className="flex flex-wrap gap-3 mt-4"
          >
            {pagina > 1 && (
              <Link
                className="btn btn-outline"
                href={`/sistema/compras?pagina=${pagina - 1}`}
              >
                Anterior
              </Link>
            )}
            {ordenes.data.length > 30 && (
              <Link
                className="btn btn-outline"
                href={`/sistema/compras?pagina=${pagina + 1}`}
              >
                Siguiente
              </Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
