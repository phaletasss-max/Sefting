"use client";
import { useActionState, useState } from "react";
import { FlujoCotizacion } from "./flujo";
import type { ContextoCotizacion } from "@/lib/sistema/contexto-cotizacion";
import { buscarCatalogoCotizacion } from "./actions";
import {
  catalogoInicial,
  lineaCatalogo,
  type OpcionCatalogo,
} from "@/lib/sistema/cotizaciones-catalogo";
import {
  estimarCotizacion,
  estimarLinea,
  lineaVacia,
  type LineaBorrador,
} from "@/lib/sistema/cotizaciones-borrador";
const dinero = (centavos: number) =>
  new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" }).format(
    centavos / 100,
  );
export function EditorCotizacion({
  contexto = null,
}: {
  contexto?: ContextoCotizacion | null;
}) {
  const [origen, setOrigen] = useState("taller"),
    [cliente, setCliente] = useState(contexto?.cliente ?? ""),
    [placa, setPlaca] = useState(contexto?.placa ?? ""),
    [vigencia, setVigencia] = useState("7"),
    [condiciones, setCondiciones] = useState(""),
    [garantia, setGarantia] = useState(""),
    [tasa, setTasa] = useState("");
  const [lineas, setLineas] = useState([{ id: 1, ...lineaVacia() }]);
  const [siguiente, setSiguiente] = useState(2);
  const total = estimarCotizacion(lineas, tasa);
  const [resultado, buscar, buscando] = useActionState(
    buscarCatalogoCotizacion,
    catalogoInicial,
  );
  const [tipoCatalogo, setTipoCatalogo] = useState<"almacenable" | "servicio">(
    "almacenable",
  );
  const [termino, setTermino] = useState("");
  function agregarCatalogo(opcion: OpcionCatalogo) {
    const nueva = { id: siguiente, ...lineaCatalogo(opcion) };
    setLineas((old) =>
      old.length === 1 && !old[0].descripcion.trim() && !old[0].precio
        ? [nueva]
        : old.length < 100
          ? [...old, nueva]
          : old,
    );
    setSiguiente((n) => n + 1);
  }
  const [generando, setGenerando] = useState(false),
    [error, setError] = useState("");
  async function descargar() {
    setGenerando(true);
    setError("");
    try {
      const res = await fetch("/sistema/documento/cotizacion-prueba", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visita: contexto?.visita,
          origen,
          cliente,
          placa,
          vigencia,
          condiciones,
          garantia,
          tasa,
          lineas,
        }),
      });
      if (!res.ok)
        throw new Error(
          "No se pudo generar el PDF. Revisa los datos y la configuración de empresa.",
        );
      if (!res.headers.get("content-type")?.includes("application/pdf"))
        throw new Error("La sesión expiró o el documento no está disponible.");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "cotizacion-prueba.pdf";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo generar el PDF.");
    } finally {
      setGenerando(false);
    }
  }
  function modificar(id: number, cambio: Partial<LineaBorrador>) {
    setLineas((old) => old.map((l) => (l.id === id ? { ...l, ...cambio } : l)));
  }
  return (
    <div className="grid gap-4">
      <section className="erp-panel erp-card">
        <h2>Datos generales</h2>
        {contexto && (
          <div className="erp-muted">
            <p>Vehículo: {contexto.vehiculo}</p>
            {contexto.solicitud && (
              <p>Solicitud registrada: {contexto.solicitud}</p>
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Origen
            <select
              disabled={!!contexto}
              value={origen}
              onChange={(e) => setOrigen(e.target.value)}
            >
              <option value="taller">Taller</option>
              <option value="mostrador">Mostrador</option>
            </select>
          </label>
          <label>
            {contexto ? "Cliente de la visita" : "Cliente ficticio"}
            <input
              readOnly={!!contexto}
              value={cliente}
              maxLength={120}
              onChange={(e) => setCliente(e.target.value)}
            />
          </label>
          {origen === "taller" && (
            <label>
              {contexto ? "Placa registrada" : "Placa ficticia"}
              <input
                readOnly={!!contexto}
                value={placa}
                maxLength={12}
                onChange={(e) => setPlaca(e.target.value.toUpperCase())}
              />
            </label>
          )}
          <label>
            Vigencia (días)
            <input
              type="number"
              min="1"
              max="365"
              value={vigencia}
              onChange={(e) => setVigencia(e.target.value)}
            />
          </label>
          <label>
            Tasa IGV de simulación (%)
            <input
              inputMode="decimal"
              value={tasa}
              onChange={(e) => setTasa(e.target.value)}
              placeholder="Parámetro a confirmar por contador"
            />
          </label>
        </div>
      </section>
      <section className="erp-panel erp-card">
        <h2>Buscar en el catálogo</h2>
        <form action={buscar} className="erp-form">
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              Tipo
              <select
                name="tipo"
                value={tipoCatalogo}
                onChange={(e) =>
                  setTipoCatalogo(e.target.value as "almacenable" | "servicio")
                }
              >
                <option value="almacenable">Repuestos y productos</option>
                <option value="servicio">Servicios y mano de obra</option>
              </select>
            </label>
            <label>
              Nombre, SKU o código de barras
              <input
                name="termino"
                required
                minLength={2}
                maxLength={80}
                value={termino}
                onChange={(e) => setTermino(e.target.value)}
              />
            </label>
          </div>
          <button className="btn btn-outline" disabled={buscando}>
            {buscando ? "Buscando…" : "Buscar"}
          </button>
        </form>
        {resultado.aviso && <p role="status">{resultado.aviso}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {resultado.opciones.map((opcion) => (
            <div
              key={opcion.id}
              className="erp-panel border border-slate-400/30 rounded-lg p-3"
            >
              <h3>{opcion.nombre}</h3>
              <p className="erp-muted text-sm">
                {opcion.tipo === "servicio" ? "Servicio" : "Repuesto"} ·{" "}
                {opcion.unidad}
                {opcion.sku ? " · " + opcion.sku : ""}
              </p>
              <p>
                {opcion.precio === null
                  ? "Sin precio registrado: completa manualmente"
                  : dinero(Math.round(opcion.precio * 100)) +
                    " · precio referencial del catálogo"}
              </p>
              {opcion.tipo === "almacenable" && (
                <p className="erp-muted text-sm">
                  {opcion.existencias.length
                    ? opcion.existencias
                        .map((e) => e.almacen + ": " + e.cantidad)
                        .join(" · ")
                    : "Sin saldo consultado para este artículo; verifica disponibilidad."}
                </p>
              )}
              <button
                type="button"
                className="btn btn-outline"
                disabled={lineas.length >= 100}
                onClick={() => agregarCatalogo(opcion)}
              >
                Añadir al borrador
              </button>
            </div>
          ))}
        </div>
        <p className="erp-muted">
          Solo consulta. No reserva stock ni confirma precios, afectación
          tributaria o venta. Confirma el importe con IGV antes de emitir una
          cotización.
        </p>
      </section>
      <section className="erp-panel erp-card">
        <h2>Detalle de productos y servicios</h2>
        <p className="erp-muted">
          Líneas libres o copiadas del catálogo como referencia. Precio incluye
          IGV cuando está gravado; descuento en soles por línea. Redondeo
          provisional por línea a dos decimales.
        </p>
        <div className="grid gap-3">
          {lineas.map((l, i) => {
            const r = estimarLinea(l, tasa);
            return (
              <fieldset
                key={l.id}
                className="erp-panel border border-slate-400/30 rounded-lg p-3"
              >
                <legend>Línea {i + 1}</legend>
                {l.catalogoId && (
                  <p className="erp-muted">
                    Artículo vinculado ·{" "}
                    {l.catalogoTipo === "servicio" ? "Servicio" : "Repuesto"}{" "}
                    <button
                      className="underline"
                      type="button"
                      onClick={() =>
                        modificar(l.id, {
                          catalogoId: undefined,
                          catalogoTipo: undefined,
                        })
                      }
                    >
                      Convertir en línea libre
                    </button>
                  </p>
                )}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="sm:col-span-2">
                    Descripción
                    <input
                      readOnly={!!l.catalogoId}
                      value={l.descripcion}
                      maxLength={240}
                      onChange={(e) =>
                        modificar(l.id, { descripcion: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Unidad
                    <input
                      readOnly={!!l.catalogoId}
                      value={l.unidad}
                      maxLength={12}
                      onChange={(e) =>
                        modificar(l.id, { unidad: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Cantidad
                    <input
                      inputMode="decimal"
                      value={l.cantidad}
                      onChange={(e) =>
                        modificar(l.id, { cantidad: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Precio unitario (S/)
                    <input
                      inputMode="decimal"
                      value={l.precio}
                      onChange={(e) =>
                        modificar(l.id, { precio: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Descuento (S/)
                    <input
                      inputMode="decimal"
                      value={l.descuento}
                      onChange={(e) =>
                        modificar(l.id, { descuento: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Afectación
                    <select
                      value={l.afectacion}
                      onChange={(e) =>
                        modificar(l.id, {
                          afectacion: e.target
                            .value as LineaBorrador["afectacion"],
                        })
                      }
                    >
                      <option value="gravado">Gravado</option>
                      <option value="exonerado">Exonerado</option>
                    </select>
                  </label>
                </div>
                <div className="flex justify-between items-center mt-3">
                  <p aria-live="polite">
                    {r
                      ? "Importe estimado: " + dinero(r.total)
                      : "Completa los datos válidos de la línea."}
                  </p>
                  <button
                    className="btn btn-outline"
                    type="button"
                    disabled={lineas.length === 1}
                    onClick={() =>
                      setLineas((old) => old.filter((x) => x.id !== l.id))
                    }
                  >
                    Quitar
                  </button>
                </div>
              </fieldset>
            );
          })}
        </div>
        <button
          className="btn btn-outline"
          type="button"
          disabled={lineas.length >= 100}
          onClick={() => {
            setLineas((old) => [...old, { id: siguiente, ...lineaVacia() }]);
            setSiguiente((n) => n + 1);
          }}
        >
          Añadir línea
        </button>
      </section>
      <section className="erp-panel erp-card">
        <h2>Condiciones comerciales</h2>
        <label>
          Condiciones de pago y plazo
          <textarea
            value={condiciones}
            onChange={(e) => setCondiciones(e.target.value)}
            maxLength={1000}
          />
        </label>
        <label>
          Garantía
          <textarea
            value={garantia}
            onChange={(e) => setGarantia(e.target.value)}
            maxLength={500}
          />
        </label>
      </section>
      <section className="erp-panel erp-card">
        <h2>Totales estimados (no oficiales)</h2>
        {total ? (
          <dl className="grid grid-cols-2 gap-2">
            <dt>Subtotal</dt>
            <dd>{dinero(total.subtotal)}</dd>
            <dt>IGV</dt>
            <dd>{dinero(total.igv)}</dd>
            <dt>Descuento</dt>
            <dd>{dinero(total.descuento)}</dd>
            <dt className="font-bold">Total</dt>
            <dd className="font-bold">{dinero(total.total)}</dd>
          </dl>
        ) : (
          <p>Indica una tasa de simulación y completa todas las líneas.</p>
        )}
        <button
          className="btn"
          type="button"
          disabled={
            generando ||
            !total ||
            !cliente.trim() ||
            (origen === "taller" && !placa.trim()) ||
            !/^\d{1,3}$/.test(vigencia) ||
            Number(vigencia) < 1 ||
            Number(vigencia) > 365
          }
          onClick={descargar}
        >
          {generando ? "Generando…" : "Descargar PDF de prueba"}
        </button>
        {error && (
          <p role="alert" className="erp-notice">
            {error}
          </p>
        )}
        <p className="erp-muted">
          El guardado, envío, aprobación, renovación, PDF oficial y conversión a
          venta requieren PT-03.1 y PT-03.2.
        </p>
      </section>
      {!contexto && (
        <FlujoCotizacion
          datos={{
            origen: origen === "taller" ? "taller" : "mostrador",
            cliente,
            placa,
            vigencia,
            condiciones,
            garantia,
            tasa,
            lineas,
          }}
        />
      )}
    </div>
  );
}
