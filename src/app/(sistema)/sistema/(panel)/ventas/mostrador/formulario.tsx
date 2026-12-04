"use client";

import { useActionState, useState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import { sol } from "@/lib/sistema/taller";
import {
  anularMostrador,
  buscarMostrador,
  guardarMostrador,
  verificarSuspendida,
} from "./actions";
import {
  claveSuspendidas,
  leerSuspendidas,
  suspenderVenta,
  type VentaSuspendida,
} from "@/lib/sistema/ventas-suspendidas";
import type { ProductoMostrador } from "./tipos";

// El reloj solo se consulta desde eventos de usuario, nunca al renderizar.
const horaEvento = () => Date.now();
type Linea = ProductoMostrador & { cantidad: string };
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
  operador,
}: {
  id: string;
  cliente: string;
  operador: string;
}) {
  const [idVenta, setIdVenta] = useState(id);
  const [suspendidas, setSuspendidas] = useState<VentaSuspendida[]>([]);
  const [avisoSuspendidas, setAvisoSuspendidas] = useState("");
  const [revisar, setRevisar] = useState<string[]>([]);
  const [retomando, setRetomando] = useState(false);
  const [ventaRegistrada, setVentaRegistrada] = useState<string | null>(null);
  const almacenamiento = claveSuspendidas(operador, cliente);
  function leer(ahora: number) {
    return leerSuspendidas(sessionStorage.getItem(almacenamiento), ahora);
  }
  function guardarLocal(v: VentaSuspendida[]) {
    sessionStorage.setItem(almacenamiento, JSON.stringify(v));
    setSuspendidas(v);
  }
  function cargar(ahora: number) {
    try {
      const v = leer(ahora);
      guardarLocal(v);
      setAvisoSuspendidas(
        v.length
          ? "Carritos de esta pestaña y cliente."
          : "No hay carritos suspendidos para este cliente.",
      );
    } catch {
      setAvisoSuspendidas(
        "El almacenamiento de esta pestaña no está disponible.",
      );
    }
  }
  function suspender(ahora: number) {
    try {
      const v = suspenderVenta(leer(ahora), idVenta, lineas, ahora);
      if (!v) {
        setAvisoSuspendidas(
          "Revisa las cantidades o el límite de diez carritos.",
        );
        return;
      }
      guardarLocal(v);
      setLineas([]);
      setRevisar([]);
      setIdVenta(crypto.randomUUID());
      setAvisoSuspendidas(
        "Carrito suspendido sin registrar venta ni mover stock.",
      );
    } catch {
      setAvisoSuspendidas("No se pudo suspender. El carrito sigue en edición.");
    }
  }
  async function retomar(id: string, ahora: number) {
    if (lineas.length || retomando) return;
    setRetomando(true);
    setVentaRegistrada(null);
    try {
      const v = leer(ahora).find((x) => x.id === id);
      if (!v) {
        cargar(ahora);
        return;
      }
      const r = await verificarSuspendida(id);
      if (r.estado === "error") {
        setAvisoSuspendidas(
          "No se pudo verificar la venta; inténtalo nuevamente.",
        );
        return;
      }
      if (r.estado === "registrada") {
        guardarLocal(leer(ahora).filter((x) => x.id !== id));
        setVentaRegistrada(id);
        setAvisoSuspendidas(
          "La venta ya está registrada. No se recuperó el carrito.",
        );
        return;
      }
      setIdVenta(v.id);
      setLineas(structuredClone(v.lineas));
      setRevisar(v.lineas.map(clave));
      setAvisoSuspendidas(
        "Carrito recuperado. Vuelve a buscar cada producto y actualiza su precio y stock antes de registrar.",
      );
    } catch {
      setAvisoSuspendidas("No se pudo recuperar el carrito.");
    } finally {
      setRetomando(false);
    }
  }
  function descartar(id: string, ahora: number) {
    try {
      guardarLocal(leer(ahora).filter((v) => v.id !== id));
      setAvisoSuspendidas(
        "Carrito local descartado; no se modificó ninguna venta.",
      );
    } catch {
      setAvisoSuspendidas("No se pudo descartar el carrito.");
    }
  }

  const [termino, setTermino] = useState("");
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [resultado, buscar, buscando] = useActionState(buscarMostrador, {
    productos: [],
    aviso: "",
  });
  const [respuesta, guardar, guardando] = useActionState(guardarMostrador, {
    error: "",
  });
  const total =
    lineas.reduce((suma, fila) => suma + totalCentimos(fila), 0) / 100;

  return (
    <>
      <section className="erp-panel erp-card">
        <h2>Ventas suspendidas en esta pestaña</h2>
        <p className="erp-muted">
          Hasta diez carritos por operador y cliente, durante ocho horas. No
          reserva stock ni guarda ventas en Supabase. No es una lista
          compartida; utiliza la misma pestaña y cliente. Evita suspender
          carritos en equipos compartidos.
        </p>
        <button
          type="button"
          className="btn btn-outline"
          disabled={retomando || guardando}
          onClick={() => cargar(horaEvento())}
        >
          Consultar suspendidas
        </button>
        {avisoSuspendidas && <p role="status">{avisoSuspendidas}</p>}
        {ventaRegistrada && (
          <a className="underline" href={"/sistema/ventas/" + ventaRegistrada}>
            Ver venta registrada
          </a>
        )}
        {suspendidas.map((v) => (
          <div
            key={v.id}
            className="flex flex-wrap items-center gap-2 border-b border-slate-400/30 py-2"
          >
            <span>
              {new Date(v.guardada).toLocaleString("es-PE", {
                timeZone: "America/Lima",
              })}{" "}
              · {v.lineas.length} líneas ·{" "}
              {sol.format(
                v.lineas.reduce((s, l) => s + totalCentimos(l), 0) / 100,
              )}
            </span>
            <button
              type="button"
              className="btn btn-outline"
              disabled={lineas.length > 0 || retomando || guardando}
              onClick={() => retomar(v.id, horaEvento())}
            >
              Retomar
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={retomando || guardando || v.id === idVenta}
              onClick={() => descartar(v.id, horaEvento())}
            >
              Descartar borrador local
            </button>
          </div>
        ))}
        {lineas.length > 0 && (
          <p className="erp-muted">
            Suspende o vacía el carrito activo antes de retomar otro.
          </p>
        )}
      </section>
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
                    <strong>{producto.nombre}</strong> · {producto.almacen} ·{" "}
                    {producto.existencia} {producto.unidad} ·{" "}
                    {sol.format(producto.precio)} con IGV
                  </p>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={
                      guardando ||
                      retomando ||
                      (lineas.length >= 20 && !agregado)
                    }
                    onClick={() => {
                      setRevisar((old) => old.filter((k) => k !== key));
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
                  {revisar.includes(key) && (
                    <p className="erp-notice">
                      Precio y stock guardados: vuelve a buscar este producto
                      para actualizarlos.
                    </p>
                  )}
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
                      setRevisar((old) => old.filter((k) => k !== key));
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
              type="button"
              className="btn btn-outline"
              disabled={guardando || retomando}
              onClick={() => suspender(horaEvento())}
            >
              Suspender carrito
            </button>
            {revisar.length > 0 && (
              <p className="erp-notice">
                Actualiza precio y stock de todas las líneas recuperadas antes
                de registrar.
              </p>
            )}
            <button
              className="btn"
              disabled={guardando || retomando || revisar.length > 0}
            >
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
