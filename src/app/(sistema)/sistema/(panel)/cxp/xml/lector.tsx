"use client";
import Link from "next/link";
import { useActionState } from "react";
import { FormularioProveedor } from "../../compras/formularios";
import { FormularioCxpManual } from "../formularios";
import { leerXml } from "./actions";

const soles = new Intl.NumberFormat("es-PE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const dia = (f: string) => f.split("-").reverse().join("/");

export function LectorXml({
  hoy,
  solicitud,
  proveedores,
}: {
  hoy: string;
  solicitud: string;
  proveedores: { id: string; nombre: string }[];
}) {
  const [estado, accion, leyendo] = useActionState(leerXml, {});
  const f = estado.factura;
  const bloqueada = !!estado.bloqueos?.length;
  return (
    <>
      <section className="erp-panel erp-card mb-5">
        <form action={accion} className="erp-form erp-inline-form">
          <label>
            XML de la factura{" "}
            <input
              name="archivo"
              type="file"
              accept=".xml,text/xml,application/xml"
              required
            />
          </label>
          <button className="btn" disabled={leyendo}>
            {leyendo ? "Leyendo…" : "Leer factura"}
          </button>
        </form>
        {estado.error && (
          <p className="erp-notice mt-3" role="alert">
            {estado.error}
          </p>
        )}
      </section>
      {f && (
        <>
          <section className="erp-panel erp-card mb-5">
            <h2>
              {f.documento} · {f.emisor}
            </h2>
            <p className="erp-muted text-sm">
              RUC {f.emisorRuc} · Emitida {dia(f.emitida)}
              {f.vence && ` · Vence ${dia(f.vence)}`}
            </p>
            <p className="mt-3">
              Base {soles.format(f.base)} · IGV {soles.format(f.igv)} ·{" "}
              <strong>
                Total {f.moneda} {soles.format(f.total)}
              </strong>
            </p>
            {[...(estado.bloqueos ?? []), ...(estado.avisos ?? [])].map(
              (texto) => (
                <p
                  key={texto}
                  className="erp-notice mt-3"
                  role={estado.bloqueos?.includes(texto) ? "alert" : "status"}
                >
                  {texto}
                </p>
              ),
            )}
            <div className="erp-table-wrap mt-4">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Descripción</th>
                    <th scope="col" className="erp-num">
                      Cantidad
                    </th>
                    <th scope="col" className="erp-num">
                      Precio con IGV
                    </th>
                    <th scope="col" className="erp-num">
                      Importe sin IGV
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {f.lineas.map((l, i) => (
                    <tr key={i}>
                      <td>{l.descripcion}</td>
                      <td className="erp-num">
                        {l.cantidad} {l.unidad}
                      </td>
                      <td className="erp-num">
                        {l.precio === null ? "—" : soles.format(l.precio)}
                      </td>
                      <td className="erp-num">{soles.format(l.importe)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          {!bloqueada && (
            <section className="erp-panel erp-card mb-5">
              <h2>Es un gasto o servicio</h2>
              <p className="erp-muted text-sm">
                Luz, alquiler, transporte o servicios. Revisa los datos y
                regístralo como cuenta por pagar.
              </p>
              <FormularioCxpManual
                key={f.emisorRuc + f.documento}
                solicitud={solicitud}
                proveedores={proveedores}
                hoy={hoy}
                iniciales={{
                  proveedor: estado.proveedor ?? "",
                  acreedor: f.emisor.slice(0, 120),
                  concepto: (f.lineas[0]?.descripcion || f.emisor)
                    .padEnd(3, ".")
                    .slice(0, 240),
                  documento: f.documento,
                  emitida: f.emitida,
                  vence: f.vence && f.vence >= f.emitida ? f.vence : f.emitida,
                  total: f.total.toFixed(2),
                }}
              />
            </section>
          )}
          {!bloqueada && (
            <section className="erp-panel erp-card">
              <h2>Son repuestos o insumos para el almacén</h2>
              <p className="erp-muted text-sm">
                Regístralos como compra para que entren al inventario. Al
                recibir, escribe {f.documento} como referencia.
              </p>
              {estado.proveedor ? (
                <Link
                  className="btn btn-outline mt-3"
                  href={`/sistema/compras?proveedor=${estado.proveedor}#nueva-orden`}
                >
                  Crear la orden de compra
                </Link>
              ) : (
                <>
                  <p className="mt-3">
                    El proveedor no está registrado. Guárdalo y continúa con la
                    orden de compra:
                  </p>
                  <FormularioProveedor
                    key={f.emisorRuc}
                    solicitud={crypto.randomUUID()}
                    iniciales={{
                      nombre: f.emisor.slice(0, 120),
                      ruc: f.emisorRuc,
                    }}
                  />
                </>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}
