import { z } from "zod";
import { randomUUID } from "node:crypto";
import { pendientesRecepcion } from "@/lib/sistema/recepcion-parcial";
import { FormularioRecepcionParcial } from "./recepcion-parcial";
import { Desplegable } from "@/components/sistema/desplegable";
import { session } from "@/lib/sistema/auth";
import { dateTime } from "@/lib/sistema/taller";
import { FormularioRecepcion } from "./formularios";

const ordenes = z.array(
  z.object({
    id: z.uuid(),
    numero: z.coerce.number(),
    proveedor: z.string(),
    creada: z.string(),
    lineas: z.array(
      z.object({
        producto: z.string(),
        nombre: z.string(),
        almacen: z.string(),
        cantidad: z.coerce.number(),
      }),
    ),
  }),
);
const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 3 });

/** Órdenes aprobadas por ingresar, sin importes (rol almacén, PT-31.1). */
export async function ComprasPorRecibir({ recibida }: { recibida: boolean }) {
  const state = await session();
  const consulta = state
    ? await state.client.rpc("compras_por_recibir_erp")
    : null;
  const lista = ordenes.safeParse(consulta?.data);
  const parciales = state && lista.success ? await Promise.all(lista.data.map(async o => {
    const q=await state.client.rpc("pendientes_compra_parcial_erp",{p_compra:o.id});
    return q.error?null:pendientesRecepcion.safeParse(q.data);
  })) : [];
  return (
    <>
      <p className="erp-label">ABASTECIMIENTO</p>
      <h1>Compras por recibir</h1>
      <p className="erp-muted">
        Órdenes aprobadas que esperan ingreso. Revisa lo que llegó contra la
        guía o factura del proveedor y confirma la recepción: el stock entra al
        almacén de cada línea.
      </p>
      {recibida && <p role="status">Recepción registrada.</p>}
      {consulta?.error || !lista.success ? (
        <p className="erp-notice" role="alert">
          No se pudieron consultar las órdenes por recibir.
        </p>
      ) : lista.data.length === 0 ? (
        <section className="erp-panel erp-card">
          <p>No hay órdenes pendientes de recepción.</p>
        </section>
      ) : (
        lista.data.map((orden,i) => (
          <section className="erp-panel erp-card" key={orden.id}>
            <h2>
              Orden {orden.numero} · {orden.proveedor}
            </h2>
            <p className="erp-muted">
              Creada el {dateTime.format(new Date(orden.creada))}
            </p>
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Repuesto</th>
                    <th scope="col">Almacén</th>
                    <th scope="col">Cantidad</th>
                  </tr>
                </thead>
                <tbody>
                  {orden.lineas.map((linea) => (
                    <tr key={`${linea.producto}-${linea.almacen}`}>
                      <td>
                        {linea.nombre}
                        <br />
                        <span className="erp-muted">{linea.producto}</span>
                      </td>
                      <td>{linea.almacen}</td>
                      <td>{cantidad.format(linea.cantidad)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Desplegable etiqueta="Recibir" primario>
              {parciales[i]?.success ? <FormularioRecepcionParcial compra={orden.id} solicitud={randomUUID()} lineas={parciales[i].data}/> : <p role="alert">No se pudo consultar lo pendiente.</p>}
              {parciales[i]?.success && parciales[i].data.every(l=>l.recibida===0) && <Desplegable etiqueta="Recepción total (incluye fecha anterior)"><FormularioRecepcion compra={orden.id}/></Desplegable>}
            </Desplegable>
          </section>
        ))
      )}
    </>
  );
}
