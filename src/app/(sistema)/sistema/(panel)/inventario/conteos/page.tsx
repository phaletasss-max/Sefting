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

export default async function Conteos() {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const [almacenes, conteos, productos] = await Promise.all([
    client
      .from("almacenes")
      .select("codigo,nombre")
      .eq("activo", true)
      .eq("virtual", false)
      .order("nombre"),
    client
      .from("conteos_erp")
      .select("id,numero,almacen,categoria,estado,abierto")
      .order("abierto", { ascending: false })
      .limit(50),
    client
      .from("productos")
      .select("categoria")
      .eq("tipo", "almacenable")
      .eq("activo", true)
      .limit(5000),
  ]);
  const categorias = [
    ...new Set(
      (productos.data ?? [])
        .map((p) => String(p.categoria ?? "").trim())
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b, "es"));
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
