"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { mediosCobroVenta, mediosConOperacion } from "@/lib/sistema/ventas";
import {
  buscarRepuestosVenta,
  registrarCobro,
  registrarVenta,
} from "./actions";

type Busqueda = Awaited<ReturnType<typeof buscarRepuestosVenta>>;
type Repuesto = Busqueda["opciones"][number];

type Linea = {
  id: number;
  tipo: "servicio" | "repuesto";
  descripcion: string;
  cantidad: string;
  precio: string;
  usarInventario: boolean;
  repuesto: Repuesto | null;
};

function SelectorRepuesto({
  seleccionado,
  elegir,
}: {
  seleccionado: Repuesto | null;
  elegir: (opcion: Repuesto) => void;
}) {
  const [termino, setTermino] = useState("");
  const [resultado, setResultado] = useState<Busqueda>({
    opciones: [],
    error: "",
  });
  const [buscando, iniciarBusqueda] = useTransition();

  function buscar() {
    if (buscando || !termino.trim()) return;
    iniciarBusqueda(async () => {
      try {
        setResultado(await buscarRepuestosVenta(termino));
      } catch {
        setResultado({
          opciones: [],
          error: "No se pudo consultar el inventario.",
        });
      }
    });
  }

  return (
    <div className="space-y-2">
      <label>
        Buscar repuesto por nombre o código{" "}
        <input
          value={termino}
          maxLength={80}
          onChange={(event) => setTermino(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            buscar();
          }}
        />
      </label>
      <button
        type="button"
        className="btn btn-outline"
        disabled={buscando || !termino.trim()}
        onClick={buscar}
      >
        {buscando ? "Buscando…" : "Buscar en inventario"}
      </button>
      {resultado.error && (
        <p className="erp-muted" role="status">
          {resultado.error}
        </p>
      )}
      {resultado.opciones.length > 0 && (
        <label>
          Resultados de inventario{" "}
          <select
            value=""
            disabled={buscando}
            onChange={(event) => {
              if (event.target.value)
                elegir(resultado.opciones[Number(event.target.value)]);
            }}
          >
            <option value="">Elegir producto y almacén</option>
            {resultado.opciones.map((opcion, index) => (
              <option
                key={JSON.stringify([opcion.producto_id, opcion.almacen])}
                value={String(index)}
              >
                {opcion.nombre} ({opcion.producto_id}) · {opcion.almacen} ·{" "}
                {opcion.existencia} {opcion.unidad}
              </option>
            ))}
          </select>
        </label>
      )}
      {seleccionado ? (
        <p role="status">
          {seleccionado.nombre} ({seleccionado.producto_id}) ·{" "}
          {seleccionado.almacen} · {seleccionado.existencia}{" "}
          {seleccionado.unidad} disponibles
        </p>
      ) : (
        <p className="erp-muted">
          Selecciona el repuesto y su almacén para registrar la venta.
        </p>
      )}
    </div>
  );
}

export function FormularioVenta({
  visita,
  descripcion,
  subtotal,
}: {
  visita: string;
  descripcion: string;
  subtotal: number;
}) {
  const [feedback, action, pending] = useActionState(registrarVenta, {
    error: "",
  });
  const siguiente = useRef(2);
  const [lineas, setLineas] = useState<Linea[]>([
    {
      id: 1,
      tipo: "servicio",
      descripcion,
      cantidad: "1",
      precio: subtotal.toFixed(2),
      usarInventario: false,
      repuesto: null,
    },
  ]);

  function actualizar(id: number, cambio: Partial<Linea>) {
    setLineas((existentes) =>
      existentes.map((linea) =>
        linea.id === id ? { ...linea, ...cambio } : linea,
      ),
    );
  }

  const faltanRepuestos = lineas.some(
    (linea) => linea.usarInventario && !linea.repuesto,
  );

  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="visita" value={visita} />
      {lineas.map((linea, index) => (
        <fieldset key={linea.id} className="erp-fields erp-card erp-panel">
          <legend>Línea {index + 1}</legend>
          <label>
            Tipo{" "}
            <select
              name="tipo"
              value={linea.tipo}
              onChange={(event) => {
                const tipo =
                  event.target.value === "repuesto" ? "repuesto" : "servicio";
                actualizar(linea.id, {
                  tipo,
                  usarInventario: tipo === "repuesto",
                  repuesto: null,
                });
              }}
            >
              <option value="servicio">Servicio</option>
              <option value="repuesto">Repuesto</option>
            </select>
          </label>
          <input
            type="hidden"
            name="producto_id"
            value={linea.repuesto?.producto_id ?? ""}
          />
          <input
            type="hidden"
            name="almacen"
            value={linea.repuesto?.almacen ?? ""}
          />
          {linea.tipo === "repuesto" && (
            <>
              <label>
                Origen del repuesto{" "}
                <select
                  value={linea.usarInventario ? "inventario" : "manual"}
                  onChange={(event) =>
                    actualizar(linea.id, {
                      usarInventario: event.target.value === "inventario",
                      repuesto: null,
                    })
                  }
                >
                  <option value="inventario">Inventario del ERP</option>
                  <option value="manual">Sin descuento de inventario</option>
                </select>
              </label>
              {linea.usarInventario && (
                <SelectorRepuesto
                  seleccionado={linea.repuesto}
                  elegir={(repuesto) =>
                    actualizar(linea.id, {
                      repuesto,
                      descripcion: repuesto.nombre.slice(0, 1000),
                    })
                  }
                />
              )}
            </>
          )}
          <label>
            Descripción{" "}
            <input
              name="descripcion"
              required
              minLength={2}
              maxLength={1000}
              value={linea.descripcion}
              onChange={(event) =>
                actualizar(linea.id, { descripcion: event.target.value })
              }
            />
          </label>
          <label>
            Cantidad{" "}
            <input
              name="cantidad"
              type="number"
              step="0.001"
              min="0.001"
              max={Math.min(99999.999, linea.repuesto?.existencia ?? 99999.999)}
              required
              value={linea.cantidad}
              onChange={(event) =>
                actualizar(linea.id, { cantidad: event.target.value })
              }
            />
          </label>
          <label>
            Precio unitario sin IGV{" "}
            <input
              name="precio"
              type="number"
              step="0.01"
              min="0"
              max="9999999999.99"
              required
              value={linea.precio}
              onChange={(event) =>
                actualizar(linea.id, { precio: event.target.value })
              }
            />
          </label>
          {lineas.length > 1 && (
            <button
              type="button"
              className="btn btn-outline"
              disabled={pending}
              onClick={() =>
                setLineas((existentes) =>
                  existentes.filter((item) => item.id !== linea.id),
                )
              }
            >
              Quitar línea {index + 1}
            </button>
          )}
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="btn btn-outline"
          disabled={pending || lineas.length >= 20}
          onClick={() => {
            const id = siguiente.current++;
            setLineas((existentes) => [
              ...existentes,
              {
                id,
                tipo: "servicio",
                descripcion: "",
                cantidad: "1",
                precio: "",
                usarInventario: false,
                repuesto: null,
              },
            ]);
          }}
        >
          Agregar línea
        </button>
        <button className="btn" disabled={pending || faltanRepuestos}>
          {pending ? "Guardando…" : "Registrar venta"}
        </button>
      </div>
      {feedback.error && (
        <p className="erp-notice" role="alert">
          {feedback.error}
        </p>
      )}
    </form>
  );
}

export function FormularioCobro({
  venta,
  intento,
  saldo,
}: {
  venta: string;
  intento: string;
  saldo: number;
}) {
  const [feedback, action, pending] = useActionState(registrarCobro, {
    error: "",
  });
  const [idIntento] = useState(intento);
  const [importe, setImporte] = useState("");
  const [medio, setMedio] = useState("efectivo");
  const [referencia, setReferencia] = useState("");

  return (
    <form action={action} className="erp-form erp-fields mt-4">
      <input type="hidden" name="id" value={idIntento} />
      <input type="hidden" name="venta" value={venta} />
      <label>
        Importe{" "}
        <input
          name="importe"
          type="number"
          step="0.01"
          min="0.01"
          max={saldo.toFixed(2)}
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
          {Object.entries(mediosCobroVenta).map(([id, titulo]) => (
            <option key={id} value={id}>
              {titulo}
            </option>
          ))}
        </select>
      </label>
      <label>
        {mediosConOperacion.includes(medio)
          ? "Número de operación (obligatorio)"
          : "Referencia"}{" "}
        <input
          name="referencia"
          maxLength={100}
          required={mediosConOperacion.includes(medio)}
          pattern={
            mediosConOperacion.includes(medio)
              ? "[A-Za-z0-9-]{3,40}"
              : undefined
          }
          value={referencia}
          onChange={(event) => setReferencia(event.target.value)}
        />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "Guardando…" : "Registrar cobro"}
      </button>
      {feedback.error && (
        <p className="erp-notice" role="alert">
          {feedback.error}
        </p>
      )}
    </form>
  );
}
