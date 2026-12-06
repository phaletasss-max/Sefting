import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import {
  leerInventario,
  totalInventario,
} from "@/lib/sistema/inventario-valorizado";
import { diaKardex, periodoKardex } from "@/lib/sistema/kardex";

const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
const soles = new Intl.NumberFormat("es-PE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const costo = new Intl.NumberFormat("es-PE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});

export default async function InventarioValorizado({
  searchParams,
}: {
  searchParams: Promise<{ fecha?: string }>;
}) {
  const { client } = await requireAccess(true);
  const { fecha: texto } = await searchParams;
  // La fecha por defecto es hoy (Lima); periodoKardex valida el formato.
  const fecha = periodoKardex(undefined, texto).hasta;
  const { data, error } = await client.rpc("inventario_valorizado_erp", {
    p_fecha: fecha,
  });
  const filas = error ? null : leerInventario(data);
  return (
    <>
      <Link className="underline" href="/sistema/inventario">
        Volver a existencias
      </Link>
      <h1>Inventario valorizado</h1>
      <p className="erp-muted">
        Cantidad, costo promedio y valor de cada repuesto por almacén según el
        kardex al cierre del día elegido.
      </p>
      <section className="erp-panel erp-card">
        <form
          className="erp-form erp-fields"
          action="/sistema/inventario/valorizado"
        >
          <label>
            Fecha{" "}
            <input name="fecha" type="date" defaultValue={fecha} required />
          </label>
          <button className="btn">Consultar</button>
        </form>
        {error && (
          <p className="erp-notice mt-3" role="alert">
            {error.code === "22023"
              ? error.message
              : "No se pudo consultar el inventario valorizado."}
          </p>
        )}
        {filas && (
          <>
            <p className="mt-3">
              <strong>
                Total al {diaKardex(fecha)}: S/{" "}
                {soles.format(totalInventario(filas))}
              </strong>{" "}
              <a
                className="btn btn-outline"
                href={`/sistema/inventario/valorizado/excel?fecha=${fecha}`}
              >
                Exportar a Excel
              </a>
            </p>
            {filas.length ? (
              <div className="erp-table-wrap mt-4">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th scope="col">Repuesto</th>
                      <th scope="col">Almacén</th>
                      <th scope="col">Cantidad</th>
                      <th scope="col">Costo promedio</th>
                      <th scope="col">Valor (S/)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((fila) => (
                      <tr key={`${fila.producto_id}|${fila.almacen}`}>
                        <td>
                          {fila.nombre}
                          <br />
                          <span className="erp-muted">{fila.producto_id}</span>
                        </td>
                        <td>{fila.almacen}</td>
                        <td>
                          {cantidad.format(fila.cantidad)} {fila.unidad}
                        </td>
                        <td>{costo.format(fila.costo_promedio)}</td>
                        <td>{soles.format(fila.valor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-3">Sin existencias a esa fecha.</p>
            )}
          </>
        )}
      </section>
    </>
  );
}
