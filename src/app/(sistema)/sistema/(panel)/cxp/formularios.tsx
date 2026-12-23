"use client";

import { useActionState, useState } from "react";
import { mediosCobro } from "@/lib/sistema/ventas";
import {
  anularCxpManual,
  pagarCxpManual,
  registrarCxpManual,
  type EstadoCxp,
} from "./actions";

function AvisoError({ texto }: { texto: string }) {
  return texto ? (
    <p className="erp-notice" role="alert">
      {texto}
    </p>
  ) : null;
}

export function FormularioCxpManual({
  solicitud,
  proveedores,
  hoy,
  iniciales,
}: {
  solicitud: string;
  proveedores: { id: string; nombre: string }[];
  hoy: string;
  /** Datos leídos de la factura XML del proveedor. */
  iniciales?: EstadoCxp["valores"];
}) {
  const [id] = useState(solicitud);
  const inicial: EstadoCxp = {
    error: "",
    valores: iniciales ?? {
      proveedor: "",
      acreedor: "",
      concepto: "",
      documento: "",
      emitida: hoy,
      vence: hoy,
      total: "",
    },
  };
  const [estado, action, pending] = useActionState(registrarCxpManual, inicial);
  const v = estado.valores;
  const [proveedor, setProveedor] = useState(v.proveedor);
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={id} />
      <label>
        Proveedor registrado (opcional)
        <select
          name="proveedor"
          value={proveedor}
          onChange={(event) => setProveedor(event.target.value)}
        >
          <option value="">— Otro acreedor —</option>
          {proveedores.map((item) => (
            <option key={item.id} value={item.id}>
              {item.nombre}
            </option>
          ))}
        </select>
      </label>
      {!proveedor && (
        <label>
          Acreedor
          <input
            name="acreedor"
            required
            minLength={2}
            maxLength={120}
            defaultValue={v.acreedor}
          />
        </label>
      )}
      <label>
        Concepto (servicio, alquiler…)
        <input
          name="concepto"
          required
          minLength={3}
          maxLength={240}
          defaultValue={v.concepto}
        />
      </label>
      <label>
        Documento (opcional)
        <input name="documento" maxLength={100} defaultValue={v.documento} />
      </label>
      <label>
        Emisión
        <input
          name="emitida"
          type="date"
          required
          max={hoy}
          defaultValue={v.emitida}
        />
      </label>
      <label>
        Vencimiento
        <input name="vence" type="date" required defaultValue={v.vence} />
      </label>
      <label>
        Total (S/)
        <input
          name="total"
          type="number"
          min="0.01"
          step="0.01"
          required
          defaultValue={v.total}
        />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Registrar cuenta por pagar"}
        </button>
      </div>
      <AvisoError texto={estado.error} />
    </form>
  );
}

export function FormularioPagoCxp({
  cxp,
  solicitud,
  saldo,
}: {
  cxp: string;
  solicitud: string;
  saldo: number;
}) {
  const [id] = useState(solicitud);
  const [estado, action, pending] = useActionState(pagarCxpManual, {
    error: "",
  });
  const [medio, setMedio] = useState("transferencia");
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="cxp" value={cxp} />
      <label>
        Importe
        <input
          name="importe"
          type="number"
          min="0.01"
          max={saldo.toFixed(2)}
          step="0.01"
          required
        />
      </label>
      <label>
        Medio de pago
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
        Referencia
        <input name="referencia" maxLength={100} />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Registrar pago"}
        </button>
      </div>
      <AvisoError texto={estado.error} />
    </form>
  );
}

export function FormularioAnularCxp({ cxp }: { cxp: string }) {
  const [estado, action, pending] = useActionState(anularCxpManual, {
    error: "",
  });
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={cxp} />
      <label>
        Motivo de la anulación
        <input name="motivo" required minLength={3} maxLength={240} />
      </label>
      <div>
        <button className="btn btn-outline" disabled={pending}>
          {pending ? "Guardando…" : "Anular cuenta"}
        </button>
      </div>
      <AvisoError texto={estado.error} />
    </form>
  );
}
