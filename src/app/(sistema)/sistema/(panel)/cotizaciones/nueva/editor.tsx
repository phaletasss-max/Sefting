"use client";

import { useActionState, useEffect, useState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import type { ContextoCotizacion } from "@/lib/sistema/contexto-cotizacion";
import {
  lineaVacia,
  origenesCotizacion,
  textosEdicionCotizacion,
  type ClienteCotizacion,
  type CotizacionParaEditar,
  type EstadoBorradorCotizacion,
  type LineaBorrador,
} from "@/lib/sistema/cotizaciones";
import {
  catalogoInicial,
  lineaCatalogo,
  type OpcionCatalogo,
} from "@/lib/sistema/cotizaciones-catalogo";
import { sol } from "@/lib/sistema/taller";
import {
  prepararLineasPrevisualizacion,
  previsualizacionNoDisponible,
  type PrevisualizacionCotizacion,
} from "@/lib/sistema/previsualizacion-cotizacion";
import {
  buscarCatalogoCotizacion,
  buscarClientesCotizacion,
  guardarCotizacion,
  previsualizarCotizacion,
} from "./actions";

const formulario = "guardar-cotizacion";
const estadoInicial: EstadoBorradorCotizacion = { error: "", valores: null };

function Importes({
  valores,
}: {
  valores: PrevisualizacionCotizacion["lineas"][number] | undefined;
}) {
  if (!valores) return null;
  if ("error" in valores) return <p className="erp-notice">{valores.error}</p>;
  return (
    <dl className="grid gap-2 tabular-nums sm:grid-cols-3">
      <div>
        <dt className="erp-muted">Subtotal</dt>
        <dd>{sol.format(valores.subtotal)}</dd>
      </div>
      <div>
        <dt className="erp-muted">IGV</dt>
        <dd>{sol.format(valores.igv)}</dd>
      </div>
      <div>
        <dt className="erp-muted">Total</dt>
        <dd className="font-semibold">{sol.format(valores.total)}</dd>
      </div>
    </dl>
  );
}

function BuscarCliente({
  elegir,
  deshabilitado,
}: {
  elegir: (cliente: ClienteCotizacion) => void;
  deshabilitado: boolean;
}) {
  const [termino, setTermino] = useState("");
  const [resultado, buscar, buscando] = useActionState(
    buscarClientesCotizacion,
    {
      clientes: [],
      aviso: "",
    },
  );
  return (
    <Desplegable
      etiqueta="Buscar cliente registrado"
      etiquetaAbierta="Cerrar búsqueda de clientes"
    >
      <form action={buscar} className="erp-form">
        <label>
          Nombre, DNI o RUC del cliente
          <input
            name="cliente_termino"
            type="search"
            required
            minLength={2}
            maxLength={80}
            value={termino}
            onChange={(event) => setTermino(event.target.value)}
          />
        </label>
        <button
          className="btn btn-outline"
          disabled={buscando || deshabilitado}
        >
          {buscando ? "Buscando…" : "Buscar cliente"}
        </button>
      </form>
      {resultado.aviso && <p role="status">{resultado.aviso}</p>}
      {resultado.clientes.length > 0 && (
        <ul className="mt-2 grid gap-2">
          {resultado.clientes.map(({ id, nombre, documento }) => (
            <li key={id}>
              <button
                type="button"
                className="btn btn-outline"
                disabled={deshabilitado}
                onClick={() => elegir({ id, nombre })}
              >
                {nombre}
                {documento ? " · " + documento : ""}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Desplegable>
  );
}

function BuscarCatalogo({
  agregar,
  deshabilitado,
}: {
  agregar: (opcion: OpcionCatalogo) => void;
  deshabilitado: boolean;
}) {
  const [resultado, buscar, buscando] = useActionState(
    buscarCatalogoCotizacion,
    catalogoInicial,
  );
  const [tipo, setTipo] = useState("almacenable");
  const [termino, setTermino] = useState("");
  return (
    <Desplegable
      etiqueta="Buscar en el catálogo"
      etiquetaAbierta="Cerrar catálogo"
    >
      <form action={buscar} className="erp-form">
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Tipo de artículo
            <select
              name="tipo"
              value={tipo}
              onChange={(event) => setTipo(event.target.value)}
            >
              <option value="almacenable">Repuestos y productos</option>
              <option value="servicio">Servicios y mano de obra</option>
            </select>
          </label>
          <label>
            Nombre, SKU o código de barras
            <input
              name="termino"
              type="search"
              required
              minLength={2}
              maxLength={80}
              value={termino}
              onChange={(event) => setTermino(event.target.value)}
            />
          </label>
        </div>
        <button className="btn btn-outline" disabled={buscando}>
          {buscando ? "Buscando…" : "Buscar artículo"}
        </button>
      </form>
      {resultado.aviso && <p role="status">{resultado.aviso}</p>}
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {resultado.opciones.map((opcion) => (
          <article key={opcion.id} className="erp-panel p-3">
            <h3>{opcion.nombre}</h3>
            <p className="erp-muted">
              {opcion.tipo === "servicio" ? "Servicio" : "Repuesto"} ·{" "}
              {opcion.unidad}
              {opcion.sku ? " · " + opcion.sku : ""}
            </p>
            <p>
              {opcion.precio === null
                ? "Completa el precio en la línea."
                : sol.format(opcion.precio) + " · precio del catálogo"}
            </p>
            {opcion.tipo === "almacenable" && resultado.stockDisponible && (
              <p className="erp-muted">
                {opcion.existencias.length
                  ? opcion.existencias
                      .map(
                        ({ almacen, cantidad, fisico, reservado }) =>
                          `${almacen}: disponible ${cantidad}` +
                          (reservado
                            ? ` (físico ${fisico}, reservado ${reservado})`
                            : ""),
                      )
                      .join(" · ")
                  : "Consulta la disponibilidad en el almacén."}
              </p>
            )}
            <button
              type="button"
              className="btn btn-outline"
              disabled={deshabilitado}
              onClick={() => agregar(opcion)}
            >
              Añadir artículo
            </button>
          </article>
        ))}
      </div>
    </Desplegable>
  );
}

export function EditorCotizacion({
  contexto = null,
  edicion,
  solicitud,
  vigenciaPorDefecto = 7,
  adicionalOrden,
  clienteInicial=null,
}: {
  contexto?: ContextoCotizacion | null;
  edicion?: CotizacionParaEditar;
  solicitud: string;
  /** Días de Configuración → Parámetros (PT-11.3). */
  vigenciaPorDefecto?: number;
  adicionalOrden?:string;
  clienteInicial?:ClienteCotizacion|null;
}) {
  const [estado, guardar, guardando] = useActionState(
    guardarCotizacion,
    estadoInicial,
  );
  const [id] = useState(estado.valores?.solicitud ?? solicitud);
  const [revision] = useState(edicion?.revision);
  const [cliente, setCliente] = useState(estado.valores?.cliente ?? clienteInicial);
  const [clienteLibre, setClienteLibre] = useState(
    estado.valores?.clienteLibre ?? "",
  );
  const [vigencia, setVigencia] = useState(
    estado.valores?.vigencia ?? edicion?.vigencia ?? String(vigenciaPorDefecto),
  );
  const [condiciones, setCondiciones] = useState(
    estado.valores?.condiciones ?? edicion?.condiciones ?? "",
  );
  const [garantia, setGarantia] = useState(
    estado.valores?.garantia ?? edicion?.garantia ?? "",
  );
  const [lineas, setLineas] = useState(() =>
    (estado.valores?.lineas ?? edicion?.lineas ?? [lineaVacia()]).map(
      (linea, i) => ({
        ...linea,
        id: i + 1,
      }),
    ),
  );
  const [calculo, setCalculo] = useState<{
    clave: string;
    resultado: PrevisualizacionCotizacion;
  } | null>(null);
  const lineasDeImporte = prepararLineasPrevisualizacion(lineas);
  const clave = lineasDeImporte.some(Boolean)
    ? JSON.stringify(lineasDeImporte)
    : null;

  useEffect(() => {
    if (clave === null) return;
    let vigente = true;
    const temporizador = setTimeout(async () => {
      const resultado = await previsualizarCotizacion(JSON.parse(clave)).catch(
        () => previsualizacionNoDisponible,
      );
      if (vigente) setCalculo({ clave, resultado });
    }, 250);
    return () => {
      vigente = false;
      clearTimeout(temporizador);
    };
  }, [clave]);

  const importes = calculo?.clave === clave ? calculo.resultado : null;
  const calculando = clave !== null && importes === null;

  function agregar(linea: LineaBorrador) {
    setLineas((actuales) => {
      if (actuales.length >= 100) return actuales;
      const nueva = { ...linea, id: (actuales.at(-1)?.id ?? 0) + 1 };
      const [primera] = actuales;
      const primeraVacia =
        actuales.length === 1 &&
        !primera.producto_id &&
        !primera.descripcion &&
        !primera.precio &&
        primera.cantidad === "1" &&
        primera.unidad === "NIU" &&
        primera.descuento === "0" &&
        primera.afectacion === "gravado";
      return linea.producto_id && primeraVacia ? [nueva] : [...actuales, nueva];
    });
  }

  function modificar(id: number, cambio: Partial<LineaBorrador>) {
    setLineas((actuales) =>
      actuales.map((linea) =>
        linea.id === id ? { ...linea, ...cambio } : linea,
      ),
    );
  }

  return (
    <>
      <section className="erp-panel erp-card">
        <h2>Datos generales</h2>
        <p className="erp-muted">
          {
            origenesCotizacion[
              edicion?.origen ?? (contexto ? "taller" : "mostrador")
            ]
          }
        </p>
        {edicion ? (
          <div>
            <p>{edicion.cliente}</p>
            {edicion.placa && <p>{edicion.placa}</p>}
          </div>
        ) : contexto ? (
          <div>
            <p>{contexto.cliente}</p>
            <p>{contexto.vehiculo}</p>
            {contexto.solicitud && <p>{contexto.solicitud}</p>}
          </div>
        ) : (
          <>
            {cliente ? (
              <div className="flex flex-wrap items-center gap-2">
                <p role="status">{cliente.nombre}</p>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={guardando}
                  onClick={() => setCliente(null)}
                >
                  Quitar cliente registrado
                </button>
              </div>
            ) : (
              <div className="erp-form">
                <label>
                  Nombre del cliente para Clientes varios
                  <input
                    form={formulario}
                    required
                    minLength={2}
                    maxLength={120}
                    value={clienteLibre}
                    disabled={guardando}
                    onChange={(event) => setClienteLibre(event.target.value)}
                  />
                </label>
              </div>
            )}
            <BuscarCliente elegir={setCliente} deshabilitado={guardando} />
          </>
        )}
        <div className="erp-form mt-3 max-w-64">
          <label>
            Vigencia (días)
            <input
              form={formulario}
              type="number"
              required
              min={1}
              max={365}
              value={vigencia}
              disabled={guardando}
              onChange={(event) => setVigencia(event.target.value)}
            />
          </label>
        </div>
      </section>

      <section className="erp-panel erp-card">
        <h2>Productos y servicios</h2>
        <p className="erp-muted">
          Introduce el precio unitario con IGV cuando la línea esté gravada y el
          descuento en soles por línea.
        </p>
        <BuscarCatalogo
          agregar={(opcion) => agregar(lineaCatalogo(opcion))}
          deshabilitado={guardando || lineas.length >= 100}
        />
        <div className="mt-3 grid gap-3">
          {lineas.map((linea, i) => (
            <fieldset
              className="erp-panel erp-form rounded-lg border border-slate-400/30 p-3"
              key={linea.id}
              disabled={guardando}
            >
              <legend>Línea {i + 1}</legend>
              {linea.producto_id && (
                <p className="erp-muted">
                  {linea.tipo === "servicio" ? "Servicio" : "Repuesto"} del
                  catálogo{" "}
                  <button
                    className="underline"
                    type="button"
                    onClick={() =>
                      modificar(linea.id, { producto_id: null, tipo: null })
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
                    form={formulario}
                    required
                    readOnly={!!linea.producto_id}
                    value={linea.descripcion}
                    maxLength={240}
                    onChange={(event) =>
                      modificar(linea.id, { descripcion: event.target.value })
                    }
                  />
                </label>
                <label>
                  Unidad
                  <input
                    form={formulario}
                    required
                    readOnly={!!linea.producto_id}
                    value={linea.unidad}
                    maxLength={12}
                    onChange={(event) =>
                      modificar(linea.id, { unidad: event.target.value })
                    }
                  />
                </label>
                <label>
                  Cantidad
                  <input
                    form={formulario}
                    required
                    inputMode="decimal"
                    maxLength={9}
                    value={linea.cantidad}
                    onChange={(event) =>
                      modificar(linea.id, { cantidad: event.target.value })
                    }
                  />
                </label>
                <label>
                  Precio unitario (S/)
                  <input
                    form={formulario}
                    required
                    inputMode="decimal"
                    maxLength={13}
                    value={linea.precio}
                    onChange={(event) =>
                      modificar(linea.id, { precio: event.target.value })
                    }
                  />
                </label>
                <label>
                  Descuento (S/)
                  <input
                    form={formulario}
                    required
                    inputMode="decimal"
                    maxLength={13}
                    value={linea.descuento}
                    onChange={(event) =>
                      modificar(linea.id, { descuento: event.target.value })
                    }
                  />
                </label>
                <label>
                  Afectación
                  <select
                    value={linea.afectacion}
                    onChange={(event) =>
                      modificar(linea.id, {
                        afectacion:
                          event.target.value === "exonerado"
                            ? "exonerado"
                            : "gravado",
                      })
                    }
                  >
                    <option value="gravado">Gravado</option>
                    <option value="exonerado">Exonerado</option>
                  </select>
                </label>
              </div>
              <Importes valores={importes?.lineas[i]} />
              <button
                className="btn btn-outline justify-self-start"
                type="button"
                disabled={lineas.length === 1}
                onClick={() =>
                  setLineas((actuales) =>
                    actuales.filter((actual) => actual.id !== linea.id),
                  )
                }
              >
                Quitar línea
              </button>
            </fieldset>
          ))}
        </div>
        <button
          className="btn btn-outline mt-3"
          type="button"
          disabled={guardando || lineas.length >= 100}
          onClick={() => agregar(lineaVacia())}
        >
          Añadir línea libre
        </button>
        <div className="erp-panel mt-3 rounded-lg border border-slate-400/30 p-3">
          <h3 className="mb-2">Totales de la cotización</h3>
          <div aria-label="Totales de la cotización" role="status">
            {calculando ? (
              <p className="erp-muted">Calculando importes…</p>
            ) : importes?.error ? (
              <p className="erp-notice">{importes.error}</p>
            ) : importes?.totales ? (
              <Importes valores={importes.totales} />
            ) : importes?.lineas.some((linea) => linea && "error" in linea) ? (
              <p className="erp-muted">
                Revisa los importes de las líneas marcadas.
              </p>
            ) : (
              <p className="erp-muted">
                Completa la cantidad, el precio y el descuento de todas las
                líneas con valores válidos.
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="erp-panel erp-card erp-form">
        <h2>Condiciones comerciales</h2>
        <label>
          Condiciones de pago y plazo
          <textarea
            value={condiciones}
            onChange={(event) => setCondiciones(event.target.value)}
            disabled={guardando}
            maxLength={1000}
          />
        </label>
        <label>
          Garantía
          <textarea
            value={garantia}
            onChange={(event) => setGarantia(event.target.value)}
            disabled={guardando}
            maxLength={500}
          />
        </label>
      </section>

      <form id={formulario} action={guardar} className="erp-form mt-4">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="adicional_orden" value={adicionalOrden??""}/>
        <input type="hidden" name="edicion" value={edicion?.id ?? ""} />
        <input type="hidden" name="revision" value={revision ?? ""} />
        <input
          type="hidden"
          name="visita"
          value={edicion?.visita ?? contexto?.visita ?? ""}
        />
        <input type="hidden" name="cliente" value={cliente?.id ?? ""} />
        <input
          type="hidden"
          name="cliente_elegido"
          value={cliente?.nombre ?? ""}
        />
        <input
          type="hidden"
          name="cliente_libre"
          value={contexto || cliente ? "" : clienteLibre}
        />
        <input type="hidden" name="vigencia" value={vigencia} />
        <input type="hidden" name="condiciones" value={condiciones} />
        <input type="hidden" name="garantia" value={garantia} />
        <input type="hidden" name="lineas" value={JSON.stringify(lineas)} />
        {estado.error && (
          <p role="alert" className="erp-notice">
            {estado.error}
          </p>
        )}
        <button className="btn justify-self-start" disabled={guardando}>
          {guardando
            ? "Guardando…"
            : edicion
              ? textosEdicionCotizacion[edicion.modo].guardar
              : "Guardar borrador"}
        </button>
      </form>
    </>
  );
}
