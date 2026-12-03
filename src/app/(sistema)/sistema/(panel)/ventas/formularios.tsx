"use client";

import { useActionState, useRef, useState } from "react";
import { mediosCobro } from "@/lib/sistema/ventas";
import { registrarCobro, registrarVenta } from "./actions";

type Linea = {
  id: number;
  tipo: "servicio" | "repuesto";
  descripcion: string;
  cantidad: string;
  precio: string;
};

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
    },
  ]);

  function actualizar(id: number, cambio: Partial<Linea>) {
    setLineas((existentes) =>
      existentes.map((linea) =>
        linea.id === id ? { ...linea, ...cambio } : linea,
      ),
    );
  }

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
              onChange={(event) =>
                actualizar(linea.id, {
                  tipo:
                    event.target.value === "repuesto" ? "repuesto" : "servicio",
                })
              }
            >
              <option value="servicio">Servicio</option>
              <option value="repuesto">Repuesto</option>
            </select>
          </label>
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
              max="99999.999"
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
              },
            ]);
          }}
        >
          Agregar línea
        </button>
        <button className="btn" disabled={pending}>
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
          {Object.entries(mediosCobro).map(([id, titulo]) => (
            <option key={id} value={id}>
              {titulo}
            </option>
          ))}
        </select>
      </label>
      <label>
        Referencia{" "}
        <input
          name="referencia"
          maxLength={100}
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
