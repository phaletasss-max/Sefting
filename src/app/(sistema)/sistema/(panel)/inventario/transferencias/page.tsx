import { AvisoCorte } from "@/components/sistema/aviso-corte";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { misPermisos } from "@/lib/sistema/acceso-accion";
import {
  cabeceraTransferencia,
  columnasCabecera,
  columnasLinea,
  estadosTransferencia,
  fechaHora,
  lineaTransferencia,
  type EstadoTransferencia,
} from "@/lib/sistema/transferencias";
import {
  FormularioAnulacion,
  FormularioEnvio,
  FormularioRecepcion,
} from "./formularios";

const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
const estados = Object.keys(estadosTransferencia) as EstadoTransferencia[];

export default async function Transferencias({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const puedeAnular = (await misPermisos()).has("transferencia.anular");
  const estado = z
    .enum(estados as [EstadoTransferencia, ...EstadoTransferencia[]])
    .catch("enviada")
    .parse((await searchParams).estado);
  const [almacenes, cabeceras] = await Promise.all([
    client
      .from("almacenes")
      .select("codigo,nombre,activo,virtual")
      .order("nombre"),
    client
      .from("transferencias_erp")
      .select(columnasCabecera, { count: "exact" })
      .eq("estado", estado)
      .order("enviada", { ascending: false })
      .limit(50),
  ]);
  const lista = z.array(cabeceraTransferencia).safeParse(cabeceras.data);
  const ids = lista.success ? lista.data.map((t) => t.id) : [];
  const detalle = ids.length
    ? await client
        .from("transferencia_lineas_erp")
        .select("transferencia_id," + columnasLinea)
        .in("transferencia_id", ids)
        .order("orden")
    : { data: [], error: null };
  const lineas = z
    .array(lineaTransferencia.extend({ transferencia_id: z.uuid() }))
    .safeParse(detalle.data);
  const nombres = Object.fromEntries(
    (almacenes.data ?? []).map((a) => [a.codigo, a.nombre]),
  ) as Record<string, string>;
  const activos = (almacenes.data ?? [])
    .filter((a) => a.activo && !a.virtual)
    .map((a) => ({ codigo: a.codigo as string, nombre: a.nombre as string }));
  const nombre = (codigo: string) => nombres[codigo] ?? codigo;
  const error =
    almacenes.error || cabeceras.error || detalle.error || !lista.success;

  return (
    <>
      <Link className="underline" href="/sistema/inventario">
        Volver a existencias
      </Link>
      <h1>Transferencias entre almacenes</h1>
      <p className="erp-muted">
        Lo enviado sale del origen y queda en tránsito; el almacén de destino lo
        tiene disponible recién cuando confirma la recepción.
      </p>
      {activos.length > 1 ? (
        <Desplegable etiqueta="Nueva transferencia" primario panel>
          <FormularioEnvio
            solicitud={crypto.randomUUID()}
            almacenes={activos}
          />
        </Desplegable>
      ) : (
        <p>Se necesitan al menos dos almacenes activos para transferir.</p>
      )}
      <nav aria-label="Estados" className="mt-4 flex flex-wrap gap-3">
        {estados.map((e) => (
          <Link
            key={e}
            className={e === estado ? "btn" : "btn btn-outline"}
            aria-current={e === estado ? "page" : undefined}
            href={`/sistema/inventario/transferencias?estado=${e}`}
          >
            {estadosTransferencia[e]}
          </Link>
        ))}
      </nav>
      <AvisoCorte
        total={cabeceras.count}
        mostrados={cabeceras.data?.length ?? 0}
        detalle="Son las más recientes en este estado."
      />
      {error ? (
        <p className="erp-notice mt-3" role="alert">
          No se pudieron consultar las transferencias.
        </p>
      ) : lista.data.length === 0 ? (
        <p className="mt-3">No hay transferencias en este estado.</p>
      ) : (
        lista.data.map((t) => {
          const propias = lineas.success
            ? lineas.data.filter((l) => l.transferencia_id === t.id)
            : [];
          return (
            <section key={t.id} className="erp-panel erp-card">
              <h2>
                TR-{t.numero} · {nombre(t.origen)} → {nombre(t.destino)}
              </h2>
              <p className="erp-muted">
                {estadosTransferencia[t.estado]} · enviada{" "}
                {fechaHora(t.enviada)}
                {t.recibida && <> · recibida {fechaHora(t.recibida)}</>}
              </p>
              {t.nota && <p>Nota: {t.nota}</p>}
              {t.nota_recepcion && <p>Recepción: {t.nota_recepcion}</p>}
              {t.motivo_anulacion && <p>Anulada: {t.motivo_anulacion}</p>}
              <div className="erp-table-wrap mt-3">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th scope="col">Repuesto</th>
                      <th scope="col">Enviado</th>
                      <th scope="col">Recibido</th>
                    </tr>
                  </thead>
                  <tbody>
                    {propias.map((l) => (
                      <tr key={l.producto_id}>
                        <td>
                          {l.producto?.nombre ?? l.producto_id}
                          <br />
                          <span className="erp-muted">{l.producto_id}</span>
                        </td>
                        <td>
                          {cantidad.format(l.cantidad)} {l.producto?.unidad}
                        </td>
                        <td>
                          {l.recibida === null
                            ? "—"
                            : cantidad.format(l.recibida)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                <a
                  className="btn btn-outline"
                  href={`/sistema/documento/transferencia/${t.id}`}
                  target="_blank"
                  rel="noopener"
                >
                  Guía interna (PDF)
                </a>
                {t.estado === "enviada" && (
                  <Desplegable etiqueta="Recibir" panel>
                    <FormularioRecepcion
                      id={t.id}
                      lineas={propias.map((l) => ({
                        producto_id: l.producto_id,
                        nombre: l.producto?.nombre ?? l.producto_id,
                        unidad: l.producto?.unidad ?? "",
                        cantidad: l.cantidad,
                      }))}
                    />
                  </Desplegable>
                )}
                {t.estado === "enviada" && puedeAnular && (
                  <Desplegable etiqueta="Anular" panel>
                    <FormularioAnulacion id={t.id} />
                  </Desplegable>
                )}
              </div>
            </section>
          );
        })
      )}
    </>
  );
}
