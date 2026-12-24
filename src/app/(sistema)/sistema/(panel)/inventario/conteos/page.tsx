import { AvisoCorte } from "@/components/sistema/aviso-corte";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { estadosConteo, fechaConteo } from "@/lib/sistema/conteos";
import { FormularioApertura } from "./formularios";

type Conteo = {
  id: string;
  numero: number;
  almacen: string;
  categoria: string | null;
  estado: keyof typeof estadosConteo;
  abierto: string;
};

/** Categorías con repuestos activos. La API entrega hasta 1000 filas por consulta. */
async function categoriasEnUso(
  client: Awaited<ReturnType<typeof requireAccess>>["client"],
) {
  const usadas = new Set<string>();
  for (let desde = 0; desde < 50_000; desde += 1000) {
    const { data } = await client
      .from("productos")
      .select("categoria")
      .eq("tipo", "almacenable")
      .eq("activo", true)
      .order("legacy_id")
      .range(desde, desde + 999);
    for (const p of data ?? []) {
      const categoria = String(p.categoria ?? "").trim();
      if (categoria) usadas.add(categoria);
    }
    if ((data?.length ?? 0) < 1000) break;
  }
  return [...usadas].sort((a, b) => a.localeCompare(b, "es"));
}

export default async function Conteos() {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const [almacenes, conteos, categorias] = await Promise.all([
    client
      .from("almacenes")
      .select("codigo,nombre")
      .eq("activo", true)
      .eq("virtual", false)
      .order("nombre"),
    client
      .from("conteos_erp")
      .select("id,numero,almacen,categoria,estado,abierto", { count: "exact" })
      .order("abierto", { ascending: false })
      .limit(50),
    categoriasEnUso(client),
  ]);
  const lista = (conteos.data ?? []) as Conteo[];
  const nombres = Object.fromEntries(
    (almacenes.data ?? []).map((a) => [a.codigo, a.nombre]),
  ) as Record<string, string>;
  return (
    <>
      <Link className="underline" href="/sistema/inventario">
        Volver a existencias
      </Link>
      <h1>Conteo físico de inventario</h1>
      <p className="erp-muted">
        Al abrir un conteo se congela el saldo del almacén; las diferencias se
        calculan contra ese saldo aunque se siga vendiendo.
      </p>
      <Desplegable etiqueta="Abrir conteo" primario panel>
        <FormularioApertura
          solicitud={crypto.randomUUID()}
          almacenes={
            (almacenes.data ?? []) as { codigo: string; nombre: string }[]
          }
          categorias={categorias}
        />
      </Desplegable>
      <section className="erp-panel erp-card">
        <AvisoCorte
          total={conteos.count}
          mostrados={lista.length}
          detalle="Son los más recientes."
        />
        {conteos.error ? (
          <p className="erp-notice" role="alert">
            No se pudieron consultar los conteos.
          </p>
        ) : lista.length ? (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th scope="col">Conteo</th>
                  <th scope="col">Almacén</th>
                  <th scope="col">Alcance</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Abierto</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link
                        className="underline"
                        href={`/sistema/inventario/conteos/${c.id}`}
                      >
                        CI-{c.numero}
                      </Link>
                    </td>
                    <td>{nombres[c.almacen] ?? c.almacen}</td>
                    <td>{c.categoria ?? "Todo el almacén"}</td>
                    <td>{estadosConteo[c.estado]}</td>
                    <td>{fechaConteo(c.abierto)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Aún no hay conteos.</p>
        )}
      </section>
    </>
  );
}
