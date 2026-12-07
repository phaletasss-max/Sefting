import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { misPermisos } from "@/lib/sistema/acceso-accion";
import {
  diferenciaConteo,
  estadosConteo,
  fechaConteo,
  resumenConteo,
} from "@/lib/sistema/conteos";
import {
  AnularConteo,
  AprobarConteo,
  CapturaConteo,
  CerrarConteo,
} from "../formularios";

const cantidad = new Intl.NumberFormat("es-PE", {
  maximumFractionDigits: 4,
});
const diferencia = new Intl.NumberFormat("es-PE", {
  maximumFractionDigits: 4,
  signDisplay: "exceptZero",
});
const soles = new Intl.NumberFormat("es-PE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});

export default async function Conteo({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const [cabecera, detalle] = await Promise.all([
    client
      .from("conteos_erp")
      .select(
        "id,numero,almacen,categoria,estado,nota,abierto,contado,aprobado,motivo_anulacion",
      )
      .eq("id", id.data)
      .maybeSingle(),
    client.rpc("conteo_diferencias_erp", { p_id: id.data }),
  ]);
  if (!cabecera.data && !cabecera.error) notFound();
  const filas = z.array(diferenciaConteo).safeParse(detalle.data);
  const c = cabecera.data as {
    id: string;
    numero: number;
    almacen: string;
    categoria: string | null;
    estado: keyof typeof estadosConteo;
    nota: string | null;
    abierto: string;
    contado: string | null;
    aprobado: string | null;
    motivo_anulacion: string | null;
  } | null;
  if (!c || detalle.error || !filas.success)
    return (
      <p className="erp-notice" role="alert">
        No se pudo consultar el conteo.
      </p>
    );
  const admin = profile.rol === "admin";
  const permisos = await misPermisos();
  const resumen = resumenConteo(filas.data);
  return (
    <>
      <Link className="underline" href="/sistema/inventario/conteos">
        Volver a conteos
      </Link>
      <h1>
        Conteo CI-{c.numero} · {c.almacen}
      </h1>
      <p className="erp-muted">
        {estadosConteo[c.estado]} · {c.categoria ?? "Todo el almacén"} · saldo
        congelado al {fechaConteo(c.abierto)}
      </p>
      {c.nota && <p>Nota: {c.nota}</p>}
      {c.motivo_anulacion && <p>Anulado: {c.motivo_anulacion}</p>}
      {c.estado === "abierto" && permisos.has("conteo.registrar") && (
        <section className="erp-panel erp-card">
          <h2>Captura</h2>
          <CapturaConteo key={c.id} id={c.id} />
        </section>
      )}
      <section className="erp-panel erp-card">
        <h2>Diferencias</h2>
        <p>
          {filas.data.length} repuestos · {resumen.pendientes} sin contar ·{" "}
          {resumen.conDiferencia} con diferencia
          {admin && resumen.valor !== null && (
            <> · valor neto S/ {soles.format(resumen.valor)}</>
          )}
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          {c.estado === "abierto" && permisos.has("conteo.registrar") && (
            <Desplegable etiqueta="Cerrar captura" panel>
              <CerrarConteo id={c.id} pendientes={resumen.pendientes} />
            </Desplegable>
          )}
          {c.estado === "contado" && permisos.has("conteo.aprobar") && (
            <Desplegable etiqueta="Aprobar" primario panel>
              <AprobarConteo id={c.id} />
            </Desplegable>
          )}
          {(c.estado === "abierto" || c.estado === "contado") &&
            permisos.has("conteo.anular") && (
              <Desplegable etiqueta="Anular" panel>
                <AnularConteo id={c.id} />
              </Desplegable>
            )}
        </div>
        {filas.data.length ? (
          <div className="erp-table-wrap mt-4">
            <table className="erp-table">
              <thead>
                <tr>
                  <th scope="col">Repuesto</th>
                  <th scope="col">Teórico</th>
                  <th scope="col">Contado</th>
                  <th scope="col">Diferencia</th>
                  {admin && <th scope="col">Valor (S/)</th>}
                </tr>
              </thead>
              <tbody>
                {filas.data.map((f) => (
                  <tr key={f.producto_id}>
                    <td>
                      {f.nombre}
                      <br />
                      <span className="erp-muted">{f.producto_id}</span>
                    </td>
                    <td>
                      {cantidad.format(f.teorico)} {f.unidad}
                    </td>
                    <td>
                      {f.contado === null ? "—" : cantidad.format(f.contado)}
                    </td>
                    <td>
                      {f.diferencia === null
                        ? "—"
                        : diferencia.format(f.diferencia)}
                    </td>
                    {admin && (
                      <td>
                        {f.valor_diferencia === null
                          ? "—"
                          : soles.format(f.valor_diferencia)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3">
            Sin repuestos todavía: escanea el primero para agregarlo.
          </p>
        )}
      </section>
    </>
  );
}
