"use client";

import { useActionState, useState } from "react";
import {
  anularTransferencia,
  buscarProductosTransferencia,
  enviarTransferencia,
  recibirTransferencia,
  type EstadoFormulario,
  type OpcionProducto,
} from "./actions";

type Almacen = { codigo: string; nombre: string };
type Linea = OpcionProducto & { cantidad: string };
const inicial: EstadoFormulario = { error: "", ok: "" };
const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });

function Avisos({ estado }: { estado: EstadoFormulario }) {
  return (
    <>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </>
  );
}

export function FormularioEnvio({
  solicitud,
  almacenes,
}: {
  solicitud: string;
  almacenes: Almacen[];
}) {
  const [id] = useState(solicitud);
  const [origen, setOrigen] = useState(almacenes[0]?.codigo ?? "");
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [busqueda, buscar, buscando] = useActionState(
    buscarProductosTransferencia,
    { error: "", opciones: [] },
  );
  const [estado, enviar, enviando] = useActionState(
    enviarTransferencia,
    inicial,
  );
  if (estado.ok) return <Avisos estado={estado} />;
  return (
    <>
      <form action={buscar} className="erp-form erp-fields">
        <label>
          Origen{" "}
          <select
            name="origen"
            value={origen}
            onChange={(event) => {
              setOrigen(event.target.value);
              setLineas([]);
            }}
            required
          >
            {almacenes.map((a) => (
              <option key={a.codigo} value={a.codigo}>
                {a.nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          Repuesto por nombre, código o código de barras{" "}
          <input name="q" required maxLength={80} />
        </label>
        <div>
          <button className="btn btn-outline" disabled={buscando || enviando}>
            Buscar
          </button>
        </div>
        {busqueda.error && <p role="status">{busqueda.error}</p>}
      </form>
      {busqueda.opciones.length > 0 && (
        <ul className="space-y-2 my-4">
          {busqueda.opciones.map((producto) => {
            const agregado = lineas.some(
              (l) => l.producto_id === producto.producto_id,
            );
            return (
              <li
                key={producto.producto_id}
                className="flex flex-wrap items-center gap-3"
              >
                <span>
                  {producto.nombre} · hay {cantidad.format(producto.existencia)}{" "}
                  {producto.unidad}
                </span>
                <button
                  type="button"
                  className="btn btn-outline"
                  aria-label={`Agregar ${producto.nombre}`}
                  disabled={agregado || lineas.length >= 50}
                  onClick={() =>
                    setLineas((actuales) => [
                      ...actuales,
                      { ...producto, cantidad: "1" },
                    ])
                  }
                >
                  {agregado ? "Agregado" : "Agregar"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <form action={enviar} className="erp-form mt-4">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="origen" value={origen} />
        <label>
          Destino{" "}
          <select name="destino" required defaultValue="">
            <option value="" disabled>
              Elige el almacén de destino
            </option>
            {almacenes
              .filter((a) => a.codigo !== origen)
              .map((a) => (
                <option key={a.codigo} value={a.codigo}>
                  {a.nombre}
                </option>
              ))}
          </select>
        </label>
        {lineas.map((linea) => (
          <fieldset
            key={linea.producto_id}
            className="erp-fields erp-panel erp-card"
          >
            <legend>{linea.nombre}</legend>
            <input type="hidden" name="producto" value={linea.producto_id} />
            <label>
              Cantidad ({linea.unidad}, hay {cantidad.format(linea.existencia)}){" "}
              <input
                name="cantidad"
                type="number"
                min="0.0001"
                max={linea.existencia}
                step="0.0001"
                required
                value={linea.cantidad}
                onChange={(event) =>
                  setLineas((actuales) =>
                    actuales.map((l) =>
                      l.producto_id === linea.producto_id
                        ? { ...l, cantidad: event.target.value }
                        : l,
                    ),
                  )
                }
              />
            </label>
            <div>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  setLineas((actuales) =>
                    actuales.filter((l) => l.producto_id !== linea.producto_id),
                  )
                }
              >
                Quitar
              </button>
            </div>
          </fieldset>
        ))}
        {lineas.length === 0 && (
          <p>Busca y agrega los repuestos que salen del origen.</p>
        )}
        <label>
          Nota (opcional) <input name="nota" maxLength={240} />
        </label>
        <div>
          <button className="btn" disabled={enviando || lineas.length === 0}>
            {enviando ? "Enviando…" : "Enviar transferencia"}
          </button>
        </div>
        <Avisos estado={estado} />
      </form>
    </>
  );
}

export function FormularioRecepcion({
  id,
  lineas,
}: {
  id: string;
  lineas: {
    producto_id: string;
    nombre: string;
    unidad: string;
    cantidad: number;
  }[];
}) {
  const [estado, recibir, recibiendo] = useActionState(
    recibirTransferencia,
    inicial,
  );
  if (estado.ok) return <Avisos estado={estado} />;
  return (
    <form action={recibir} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <p className="erp-muted">
        Cuenta lo que llegó. Si falta algo, corrige la cantidad y explica la
        diferencia: lo faltante sale del tránsito como merma.
      </p>
      {lineas.map((linea) => (
        <label key={linea.producto_id}>
          {linea.nombre} (enviado {cantidad.format(linea.cantidad)}{" "}
          {linea.unidad}){" "}
          <input type="hidden" name="producto" value={linea.producto_id} />
          <input
            name="recibida"
            type="number"
            min="0"
            max={linea.cantidad}
            step="0.0001"
            required
            defaultValue={linea.cantidad}
          />
        </label>
      ))}
      <label>
        Nota de recepción (obligatoria si hay diferencias){" "}
        <input name="nota" maxLength={240} />
      </label>
      <div>
        <button className="btn" disabled={recibiendo}>
          {recibiendo ? "Registrando…" : "Confirmar recepción"}
        </button>
      </div>
      <Avisos estado={estado} />
    </form>
  );
}

export function FormularioAnulacion({ id }: { id: string }) {
  const [estado, anular, anulando] = useActionState(
    anularTransferencia,
    inicial,
  );
  if (estado.ok) return <Avisos estado={estado} />;
  return (
    <form action={anular} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <label>
        Motivo de la anulación{" "}
        <input name="motivo" required minLength={3} maxLength={240} />
      </label>
      <div>
        <button className="btn btn-outline" disabled={anulando}>
          Anular y devolver al origen
        </button>
      </div>
      <Avisos estado={estado} />
    </form>
  );
}
