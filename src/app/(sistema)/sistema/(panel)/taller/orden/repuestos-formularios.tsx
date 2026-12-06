"use client";

import { useActionState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import type { EstadoOrden } from "./actions";
import { Mensajes } from "./formularios";
import {
  buscarRepuestoOrden,
  consumirRepuesto,
  devolverConsumo,
  type BusquedaRepuesto,
} from "./repuestos-actions";

const inicial: EstadoOrden = { error: "", ok: "", valores: null, intento: 0 };
const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });

/** Formulario de consumo: de una reserva (sin elegir producto) o de un repuesto adicional. */
export function ConsumirRepuesto({
  visita,
  orden,
  solicitud,
  etiqueta,
  reserva = "",
  producto = "",
  almacen = "",
  sugerida,
}: {
  visita: string;
  orden: string;
  solicitud: string;
  etiqueta: string;
  reserva?: string;
  producto?: string;
  almacen?: string;
  sugerida: number;
}) {
  const [estado, action, pending] = useActionState(consumirRepuesto, inicial);
  const v = estado.valores;
  return (
    <Desplegable etiqueta={etiqueta} etiquetaAbierta="Cerrar">
      <form key={estado.intento} action={action} className="erp-form">
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="orden" value={orden} />
        <input
          type="hidden"
          name="solicitud"
          value={v?.solicitud ?? solicitud}
        />
        <input type="hidden" name="reserva" value={reserva} />
        <input type="hidden" name="producto" value={producto} />
        <input type="hidden" name="almacen" value={almacen} />
        <label>
          Cantidad
          <input
            name="cantidad"
            inputMode="decimal"
            required
            pattern="\d{1,5}(\.\d{1,3})?"
            defaultValue={v?.cantidad ?? String(sugerida)}
          />
        </label>
        <label>
          Nota (opcional)
          <input name="nota" maxLength={240} defaultValue={v?.nota ?? ""} />
        </label>
        <button className="btn" disabled={pending}>
          {pending ? "Registrando…" : "Registrar salida del almacén"}
        </button>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function DevolverConsumo({
  visita,
  consumo,
  maximo,
}: {
  visita: string;
  consumo: string;
  maximo: number;
}) {
  const [estado, action, pending] = useActionState(devolverConsumo, inicial);
  const v = estado.valores;
  return (
    <Desplegable etiqueta="Devolver al almacén" etiquetaAbierta="No devolver">
      <form key={estado.intento} action={action} className="erp-form">
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="consumo" value={consumo} />
        <label>
          Cantidad (hasta {cantidad.format(maximo)})
          <input
            name="cantidad"
            inputMode="decimal"
            required
            pattern="\d{1,5}(\.\d{1,3})?"
            defaultValue={v?.cantidad ?? String(maximo)}
          />
        </label>
        <label>
          Motivo
          <input
            name="motivo"
            required
            minLength={3}
            maxLength={240}
            defaultValue={v?.motivo ?? ""}
          />
        </label>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Registrar devolución"}
        </button>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

const busquedaInicial: BusquedaRepuesto = {
  termino: "",
  aviso: "",
  repuestos: [],
};

/** Busca un repuesto del almacén y registra su consumo como adicional. */
export function RepuestoAdicional({
  visita,
  orden,
}: {
  visita: string;
  orden: string;
}) {
  const [busqueda, buscar, buscando] = useActionState(
    buscarRepuestoOrden,
    busquedaInicial,
  );
  return (
    <Desplegable etiqueta="Repuesto adicional" etiquetaAbierta="Cerrar">
      <form action={buscar} className="erp-form erp-fields">
        <label>
          Código o nombre del repuesto
          <input
            name="termino"
            type="search"
            required
            minLength={2}
            maxLength={80}
            defaultValue={busqueda.termino}
          />
        </label>
        <button className="btn btn-outline" disabled={buscando}>
          {buscando ? "Buscando…" : "Buscar en el almacén"}
        </button>
      </form>
      {busqueda.aviso && <p role="status">{busqueda.aviso}</p>}
      {busqueda.repuestos.length > 0 && (
        <ul className="mt-2 space-y-2">
          {busqueda.repuestos.map((r) => (
            <li key={r.producto_id + "|" + r.almacen}>
              {r.nombre} <span className="erp-muted">({r.producto_id})</span> ·{" "}
              {r.almacen} · disponible {cantidad.format(r.disponible)}{" "}
              {r.unidad}
              <ConsumirRepuesto
                visita={visita}
                orden={orden}
                solicitud={r.solicitud}
                etiqueta="Usar en la orden"
                producto={r.producto_id}
                almacen={r.almacen}
                sugerida={1}
              />
            </li>
          ))}
        </ul>
      )}
    </Desplegable>
  );
}
