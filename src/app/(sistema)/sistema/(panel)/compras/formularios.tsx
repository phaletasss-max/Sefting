"use client";

import { useActionState, useState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import { mediosCobro } from "@/lib/sistema/ventas";
import {
  anularCompra,
  buscarProductosCompra,
  crearCompra,
  crearProveedor,
  editarCompra,
  pagarCompra,
  recibirCompra,
} from "./actions";

type Producto = Awaited<
  ReturnType<typeof buscarProductosCompra>
>["opciones"][number];
export type Linea = Producto & { cantidad: string; costo: string };
const idLinea = (producto: Producto) =>
  JSON.stringify([producto.producto_id, producto.almacen]);

export function FormularioProveedor({
  solicitud,
  iniciales,
}: {
  solicitud: string;
  iniciales?: { nombre: string; ruc: string };
}) {
  const [id] = useState(solicitud);
  const [estado, action, pending] = useActionState(crearProveedor, {
    error: "",
  });
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={id} />
      <label>
        Nombre o razón social{" "}
        <input
          name="nombre"
          required
          minLength={2}
          maxLength={120}
          defaultValue={iniciales?.nombre}
        />
      </label>
      <label>
        RUC{" "}
        <input
          name="ruc"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]{11}"
          maxLength={11}
          defaultValue={iniciales?.ruc}
        />
      </label>
      <label>
        Contacto <input name="contacto" maxLength={120} />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          Guardar proveedor
        </button>
      </div>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
    </form>
  );
}

export function FormularioCompra({
  solicitud,
  proveedores,
  proveedorInicial,
  edicion,
  iniciales,
}: {
  solicitud: string;
  proveedores: { id: string; nombre: string }[];
  proveedorInicial: string;
  /** Líneas actuales de una orden pendiente: el formulario la corrige en vez de crear otra. */
  edicion?: Linea[];
  /** Líneas precargadas para una orden nueva (por ejemplo, la compra sugerida por stock mínimo). */
  iniciales?: Linea[];
}) {
  const [id] = useState(solicitud);
  const [proveedor, setProveedor] = useState(proveedorInicial);
  const [lineas, setLineas] = useState<Linea[]>(edicion ?? iniciales ?? []);
  const [busqueda, buscar, buscando] = useActionState(buscarProductosCompra, {
    error: "",
    opciones: [],
  });
  const [estado, guardar, guardando] = useActionState(
    edicion ? editarCompra : crearCompra,
    { error: "" },
  );

  function cambiar(clave: string, campo: "cantidad" | "costo", valor: string) {
    setLineas((actuales) =>
      actuales.map((linea) =>
        idLinea(linea) === clave ? { ...linea, [campo]: valor } : linea,
      ),
    );
  }

  return (
    <>
      <form action={buscar} className="erp-form">
        <label>
          Buscar productos por nombre o código{" "}
          <input name="q" required maxLength={80} />
        </label>
        <div>
          <button className="btn btn-outline" disabled={buscando || guardando}>
            Buscar
          </button>
        </div>
        {busqueda.error && <p role="status">{busqueda.error}</p>}
      </form>
      {busqueda.opciones.length > 0 && (
        <ul className="space-y-2 my-4">
          {busqueda.opciones.map((producto) => {
            const clave = idLinea(producto);
            const agregado = lineas.some((linea) => idLinea(linea) === clave);
            return (
              <li key={clave} className="flex flex-wrap items-center gap-3">
                <span>
                  {producto.nombre} · {producto.almacen}
                </span>
                <button
                  type="button"
                  className="btn btn-outline"
                  aria-label={`Agregar ${producto.nombre} · ${producto.almacen}`}
                  disabled={guardando || agregado || lineas.length >= 20}
                  onClick={() =>
                    setLineas((actuales) => [
                      ...actuales,
                      { ...producto, cantidad: "1", costo: "" },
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
      <form action={guardar} className="erp-form mt-4">
        <input type="hidden" name="id" value={id} />
        {!edicion && (
          <label>
            Proveedor{" "}
            <select
              name="proveedor"
              value={proveedor}
              onChange={(event) => setProveedor(event.target.value)}
              required
            >
              <option value="">Selecciona un proveedor</option>
              {proveedores.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        {lineas.map((linea) => {
          const clave = idLinea(linea);
          return (
            <fieldset key={clave} className="erp-fields erp-panel erp-card">
              <legend>
                {linea.nombre} · {linea.almacen}
              </legend>
              <input type="hidden" name="producto" value={linea.producto_id} />
              <input type="hidden" name="almacen" value={linea.almacen} />
              <label>
                Cantidad{linea.unidad ? ` (${linea.unidad})` : ""}{" "}
                <input
                  name="cantidad"
                  type="number"
                  min="0.001"
                  max="99999.999"
                  step="0.001"
                  required
                  value={linea.cantidad}
                  onChange={(event) =>
                    cambiar(clave, "cantidad", event.target.value)
                  }
                />
              </label>
              <label>
                Costo unitario facturado{" "}
                <input
                  name="costo"
                  type="number"
                  min="0.01"
                  max="99999999.99"
                  step="0.01"
                  required
                  value={linea.costo}
                  onChange={(event) =>
                    cambiar(clave, "costo", event.target.value)
                  }
                />
              </label>
              <div>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={guardando}
                  onClick={() =>
                    setLineas((actuales) =>
                      actuales.filter((item) => idLinea(item) !== clave),
                    )
                  }
                >
                  Quitar línea
                </button>
              </div>
            </fieldset>
          );
        })}
        {lineas.length === 0 && (
          <p>Busca y agrega un producto para crear la orden.</p>
        )}
        <div>
          <button className="btn" disabled={guardando || lineas.length === 0}>
            {edicion ? "Guardar corrección" : "Crear orden"}
          </button>
        </div>
        {estado.error && (
          <p className="erp-notice" role="alert">
            {estado.error}
          </p>
        )}
      </form>
    </>
  );
}

export function FormularioRecepcion({ compra }: { compra: string }) {
  const [estado, action, pending] = useActionState(recibirCompra, {
    error: "",
  });
  const [referencia, setReferencia] = useState("");
  const [vence, setVence] = useState("");
  const [fecha, setFecha] = useState("");
  const [motivo, setMotivo] = useState("");
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={compra} />
      <label>
        Referencia del proveedor{" "}
        <input
          name="referencia"
          maxLength={100}
          value={referencia}
          onChange={(event) => setReferencia(event.target.value)}
        />
      </label>
      <label>
        Vencimiento{" "}
        <input
          name="vence"
          type="date"
          value={vence}
          onChange={(event) => setVence(event.target.value)}
        />
      </label>
      <label>
        Fecha de recepción (solo si fue antes de hoy){" "}
        <input
          name="fecha"
          type="date"
          value={fecha}
          onChange={(event) => setFecha(event.target.value)}
        />
      </label>
      {fecha && (
        <label>
          Motivo de la fecha anterior{" "}
          <input
            name="motivo"
            maxLength={240}
            required
            value={motivo}
            onChange={(event) => setMotivo(event.target.value)}
          />
        </label>
      )}
      <div>
        <button className="btn" disabled={pending}>
          Confirmar recepción total
        </button>
      </div>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
    </form>
  );
}

export function FormularioPagoProveedor({
  compra,
  solicitud,
  saldo,
}: {
  compra: string;
  solicitud: string;
  saldo: number;
}) {
  const [id] = useState(solicitud);
  const [estado, action, pending] = useActionState(pagarCompra, { error: "" });
  const [importe, setImporte] = useState("");
  const [medio, setMedio] = useState("transferencia");
  const [referencia, setReferencia] = useState("");
  return (
    <form action={action} className="erp-form erp-fields mt-4">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="compra" value={compra} />
      <label>
        Importe{" "}
        <input
          name="importe"
          type="number"
          min="0.01"
          max={saldo.toFixed(2)}
          step="0.01"
          required
          value={importe}
          onChange={(event) => setImporte(event.target.value)}
        />
      </label>
      <label>
        Medio de pago{" "}
        <select
          name="medio"
          value={medio}
          onChange={(event) => setMedio(event.target.value)}
        >
          {Object.entries(mediosCobro).map(([codigo, nombre]) => (
            <option key={codigo} value={codigo}>
              {nombre}
            </option>
          ))}
        </select>
      </label>
      {medio === "efectivo" && (
        <p className="erp-muted">
          Si tienes un turno de caja abierto, este pago también se registrará
          como retiro del turno.
        </p>
      )}
      <label>
        Referencia{" "}
        <input
          name="referencia"
          maxLength={100}
          value={referencia}
          onChange={(event) => setReferencia(event.target.value)}
        />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          Registrar pago
        </button>
      </div>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
    </form>
  );
}

export function FormularioAnulacionCompra({ compra }: { compra: string }) {
  const [estado, action, pending] = useActionState(anularCompra, {
    error: "",
  });
  return (
    <Desplegable etiqueta="Anular orden">
      <p className="erp-muted text-sm">
        Solo se anula una orden que aún no se recibió. No mueve el stock.
      </p>
      <form action={action} className="erp-form mt-4">
        <input type="hidden" name="id" value={compra} />
        <label>
          Motivo{" "}
          <textarea name="motivo" required minLength={3} maxLength={240} />
        </label>
        <div>
          <button className="btn btn-outline" disabled={pending}>
            {pending ? "Anulando…" : "Confirmar anulación"}
          </button>
        </div>
        {estado.error && (
          <p className="erp-notice" role="alert">
            {estado.error}
          </p>
        )}
      </form>
    </Desplegable>
  );
}
