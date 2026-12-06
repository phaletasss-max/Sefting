"use client";

import { useActionState, useState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import { sol } from "@/lib/sistema/taller";
import {
  anularMostrador,
  anularSuspendida,
  buscarMostrador,
  guardarMostrador,
  suspenderMostrador,
} from "./actions";
import type { ProductoMostrador } from "./tipos";

export type Linea = ProductoMostrador & { cantidad: string };
const clave = (producto: ProductoMostrador) =>
  JSON.stringify([producto.producto_id, producto.almacen]);
const totalCentimos = ({ precio, cantidad }: Linea) =>
  Math.floor(
    (Math.round(precio * 100) * Math.round(Number(cantidad) * 1000) + 500) /
      1000,
  );

export function FormularioMostrador({
  id,
  cliente,
  inicial = [],
}: {
  id: string;
  cliente: string;
  /** Líneas de una venta suspendida retomada, con precio y stock actuales. */
  inicial?: Linea[];
}) {
  const idVenta = id;

  const [termino, setTermino] = useState("");
  const [lineas, setLineas] = useState<Linea[]>(inicial);
  const [resultado, buscar, buscando] = useActionState(buscarMostrador, {
    productos: [],
    aviso: "",
  });
  const [respuesta, guardar, guardando] = useActionState(guardarMostrador, {
    error: "",
  });
  const [suspension, suspender, suspendiendo] = useActionState(
    suspenderMostrador,
    { error: "" },
  );
  const total =
    lineas.reduce((suma, fila) => suma + totalCentimos(fila), 0) / 100;

  return (
    <>
      <section className="erp-panel erp-card">
        <h2>Buscar repuestos</h2>
        <form action={buscar} className="erp-form erp-fields">
          <label>
            Nombre o código{" "}
            <input
              name="termino"
              minLength={2}
              maxLength={80}
              required
              value={termino}
              onChange={(evento) => setTermino(evento.target.value)}
            />
          </label>
          <button className="btn btn-outline" disabled={buscando}>
            {buscando ? "Buscando…" : "Buscar"}
          </button>
        </form>
        {resultado.aviso && <p role="status">{resultado.aviso}</p>}
        {resultado.productos.length > 0 && (
          <ul className="space-y-2">
            {resultado.productos.map((producto) => {
              const key = clave(producto);
              const agregado = lineas.some((fila) => clave(fila) === key);
              return (
                <li
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <p>
                    <strong>{producto.nombre}</strong> · {producto.almacen} ·
                    disponible {producto.existencia} {producto.unidad}
                    {!!producto.reservado && (
                      <span className="erp-muted">
                        {" "}
                        (físico {producto.fisico}, reservado{" "}
                        {producto.reservado})
                      </span>
                    )}{" "}
                    · {sol.format(producto.precio)} con IGV
                  </p>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={guardando || (lineas.length >= 20 && !agregado)}
                    onClick={() => {
                      setLineas((filas) =>
                        agregado
                          ? filas.map((fila) =>
                              clave(fila) === key
                                ? { ...producto, cantidad: fila.cantidad }
                                : fila,
                            )
                          : [
                              ...filas,
                              {
                                ...producto,
                                cantidad: String(
                                  Math.min(
                                    1,
                                    Math.floor(producto.existencia * 1000) /
                                      1000,
                                  ),
                                ),
                              },
                            ],
                      );
                    }}
                  >
                    {agregado ? "Actualizar precio y stock" : "Agregar"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="erp-panel erp-card">
        <h2>Detalle de la venta</h2>
        {lineas.length === 0 ? (
          <p>Agrega un repuesto para comenzar.</p>
        ) : (
          <form action={guardar} className="erp-form">
            <input type="hidden" name="id" value={idVenta} />
            <input type="hidden" name="cliente" value={cliente} />
            {lineas.map((fila) => {
              const key = clave(fila);
              return (
                <fieldset key={key} className="erp-panel erp-card">
                  <legend>{fila.nombre}</legend>
                  <p>
                    {fila.almacen} · {sol.format(fila.precio)} con IGV
                  </p>
                  <input
                    type="hidden"
                    name="producto"
                    value={fila.producto_id}
                  />
                  <input type="hidden" name="almacen" value={fila.almacen} />
                  <input
                    type="hidden"
                    name="precio"
                    value={fila.precio.toFixed(2)}
                  />
                  <label>
                    Cantidad{" "}
                    <input
                      name="cantidad"
                      type="number"
                      step="0.001"
                      min="0.001"
                      max={Math.min(fila.existencia, 999.999)}
                      required
                      value={fila.cantidad}
                      onChange={(evento) => {
                        const cantidad = evento.target.value;
                        setLineas((filas) =>
                          filas.map((item) =>
                            clave(item) === key ? { ...item, cantidad } : item,
                          ),
                        );
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={guardando}
                    onClick={() => {
                      setLineas((filas) =>
                        filas.filter((item) => clave(item) !== key),
                      );
                    }}
                  >
                    Quitar {fila.nombre}
                  </button>
                </fieldset>
              );
            })}
            <p>
              Total con IGV <strong>{sol.format(total)}</strong>
            </p>
            <button
              className="btn btn-outline"
              formAction={suspender}
              formNoValidate
              disabled={guardando || suspendiendo}
            >
              {suspendiendo ? "Suspendiendo…" : "Suspender venta"}
            </button>
            <p className="erp-muted text-sm">
              Suspender guarda la venta sin cobrar, sin mover stock y sin tocar
              la caja. Solo tú o un administrador pueden retomarla.
            </p>
            {suspension.error && (
              <p className="erp-notice" role="alert">
                {suspension.error}
              </p>
            )}
            <button className="btn" disabled={guardando || suspendiendo}>
              {guardando ? "Registrando…" : "Registrar venta de mostrador"}
            </button>
            {respuesta.error && (
              <p className="erp-notice" role="alert">
                {respuesta.error}
              </p>
            )}
          </form>
        )}
      </section>
    </>
  );
}

/** Anula una venta suspendida con motivo (no se borra). */
export function FormularioAnularSuspendida({
  id,
  cliente,
}: {
  id: string;
  cliente: string;
}) {
  const [estado, anular, pendiente] = useActionState(anularSuspendida, {
    error: "",
  });
  return (
    <Desplegable etiqueta="Anular" etiquetaAbierta="Cancelar">
      <form action={anular} className="erp-form">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="cliente" value={cliente} />
        <label>
          Motivo <input name="motivo" required minLength={3} maxLength={240} />
        </label>
        <button className="btn btn-outline" disabled={pendiente}>
          {pendiente ? "Anulando…" : "Anular venta suspendida"}
        </button>
        {estado.error && (
          <p className="erp-notice" role="alert">
            {estado.error}
          </p>
        )}
      </form>
    </Desplegable>
  );
}

export function FormularioAnulacionMostrador({ venta }: { venta: string }) {
  const [estado, anular, pendiente] = useActionState(anularMostrador, {
    error: "",
  });
  const [motivo, setMotivo] = useState("");
  return (
    <Desplegable
      panel
      etiqueta="Anular venta sin cobros"
      etiquetaAbierta="Cancelar anulación"
    >
      <p>La anulación devuelve los repuestos al almacén de origen.</p>
      <form action={anular} className="erp-form mt-4">
        <input type="hidden" name="venta" value={venta} />
        <label>
          Motivo{" "}
          <textarea
            name="motivo"
            required
            minLength={3}
            maxLength={240}
            value={motivo}
            onChange={(evento) => setMotivo(evento.target.value)}
          />
        </label>
        <button className="btn btn-outline" disabled={pendiente}>
          {pendiente ? "Anulando…" : "Confirmar anulación"}
        </button>
      </form>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
    </Desplegable>
  );
}
