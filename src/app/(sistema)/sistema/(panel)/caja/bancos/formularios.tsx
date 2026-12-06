"use client";

import { useActionState, useState, type ReactNode } from "react";
import {
  anularMovimientoBanco,
  depositarCaja,
  guardarCuenta,
  registrarConciliacion,
  registrarMovimientoBanco,
  vincularOperacion,
  type EstadoBanco,
} from "./actions";

type Accion = (previo: EstadoBanco, form: FormData) => Promise<EstadoBanco>;
const inicial: EstadoBanco = { error: "" };

/** Formulario con useActionState que conserva lo escrito si la base rechaza el envío. */
function Formulario({
  accion,
  boton,
  enviando,
  children,
  className = "erp-form erp-fields",
}: {
  accion: Accion;
  boton: string;
  enviando: string;
  children: (valores: Record<string, string>) => ReactNode;
  className?: string;
}) {
  const [estado, action, pending] = useActionState<EstadoBanco, FormData>(
    accion,
    inicial,
  );
  const valores = estado.valores ?? {};
  return (
    <form
      action={action}
      className={className}
      key={JSON.stringify(estado.valores ?? {})}
    >
      {children(valores)}
      <button className="btn" disabled={pending}>
        {pending ? enviando : boton}
      </button>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
    </form>
  );
}

export type CuentaEditable = {
  id: string;
  banco: string;
  nombre: string;
  numero: string;
  cci: string | null;
  saldo_inicial: number;
  fecha_saldo_inicial: string;
  medios_cobro: string[];
  activa: boolean;
  motivo_desactivacion: string | null;
};

const nombresMedios: Record<string, string> = {
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  yape: "Yape",
  plin: "Plin",
};

export function FormularioCuenta({
  intento,
  cuenta,
  hoy,
}: {
  intento: string;
  cuenta?: CuentaEditable;
  hoy: string;
}) {
  const [id] = useState(cuenta?.id ?? intento);
  return (
    <Formulario
      accion={guardarCuenta}
      boton={cuenta ? "Guardar cambios" : "Crear cuenta"}
      enviando="Guardando…"
    >
      {(v) => {
        const medios = v.id
          ? (v.medios_cobro ?? "").split(",").filter(Boolean)
          : (cuenta?.medios_cobro ?? []);
        return (
          <>
            <input type="hidden" name="id" value={id} />
            <label>
              Banco
              <input
                name="banco"
                required
                minLength={2}
                maxLength={80}
                defaultValue={v.banco ?? cuenta?.banco ?? ""}
              />
            </label>
            <label>
              Nombre de la cuenta
              <input
                name="nombre"
                required
                minLength={2}
                maxLength={80}
                placeholder="Cuenta corriente soles"
                defaultValue={v.nombre ?? cuenta?.nombre ?? ""}
              />
            </label>
            <label>
              Número de cuenta
              <input
                name="numero"
                required
                maxLength={40}
                defaultValue={v.numero ?? cuenta?.numero ?? ""}
              />
            </label>
            <label>
              CCI (20 dígitos, opcional)
              <input
                name="cci"
                inputMode="numeric"
                maxLength={20}
                defaultValue={v.cci ?? cuenta?.cci ?? ""}
              />
            </label>
            <label>
              Saldo inicial (S/)
              <input
                name="saldo_inicial"
                inputMode="decimal"
                required
                defaultValue={
                  v.saldo_inicial ?? cuenta?.saldo_inicial.toFixed(2) ?? "0.00"
                }
              />
            </label>
            <label>
              Fecha del saldo inicial
              <input
                name="fecha_saldo_inicial"
                type="date"
                required
                max={hoy}
                defaultValue={
                  v.fecha_saldo_inicial ?? cuenta?.fecha_saldo_inicial ?? hoy
                }
              />
            </label>
            <fieldset>
              <legend>Cobros que llegan a esta cuenta</legend>
              {Object.entries(nombresMedios).map(([m, nombre]) => (
                <label key={m} className="erp-check">
                  <input
                    type="checkbox"
                    name="medios_cobro"
                    value={m}
                    defaultChecked={medios.includes(m)}
                  />
                  {nombre}
                </label>
              ))}
            </fieldset>
            {cuenta && (
              <>
                <label>
                  Estado
                  <select
                    name="activa"
                    defaultValue={v.activa ?? (cuenta.activa ? "si" : "no")}
                  >
                    <option value="si">Activa</option>
                    <option value="no">Desactivada</option>
                  </select>
                </label>
                <label>
                  Motivo de desactivación
                  <input
                    name="motivo_desactivacion"
                    maxLength={240}
                    defaultValue={
                      v.motivo_desactivacion ??
                      cuenta.motivo_desactivacion ??
                      ""
                    }
                  />
                </label>
              </>
            )}
            {!cuenta && <input type="hidden" name="activa" value="si" />}
            {!cuenta && (
              <input type="hidden" name="motivo_desactivacion" value="" />
            )}
          </>
        );
      }}
    </Formulario>
  );
}

export function FormularioDeposito({
  intento,
  turno,
  cuentas,
}: {
  intento: string;
  turno: string;
  cuentas: { id: string; nombre: string; banco: string }[];
}) {
  const [id] = useState(intento);
  return (
    <Formulario
      accion={depositarCaja}
      boton="Registrar depósito"
      enviando="Guardando…"
    >
      {(v) => (
        <>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="turno" value={turno} />
          <label>
            Cuenta de destino
            <select name="cuenta" required defaultValue={v.cuenta ?? ""}>
              <option value="">Elige la cuenta</option>
              {cuentas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.banco} · {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label>
            Importe en efectivo (S/)
            <input
              name="importe"
              type="number"
              min="0.01"
              step="0.01"
              required
              defaultValue={v.importe ?? ""}
            />
          </label>
          <label>
            Número de operación del depósito
            <input
              name="operacion"
              required
              maxLength={100}
              defaultValue={v.operacion ?? ""}
            />
          </label>
        </>
      )}
    </Formulario>
  );
}

export function FormularioMovimientoBanco({
  intento,
  cuenta,
  hoy,
}: {
  intento: string;
  cuenta: string;
  hoy: string;
}) {
  const [id] = useState(intento);
  return (
    <Formulario
      accion={registrarMovimientoBanco}
      boton="Registrar movimiento"
      enviando="Guardando…"
    >
      {(v) => (
        <>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="cuenta" value={cuenta} />
          <label>
            Tipo
            <select name="tipo" defaultValue={v.tipo ?? "egreso"}>
              <option value="egreso">Egreso (comisión, cargo)</option>
              <option value="ingreso">Ingreso (interés, abono)</option>
            </select>
          </label>
          <label>
            Fecha
            <input
              name="fecha"
              type="date"
              required
              max={hoy}
              defaultValue={v.fecha ?? hoy}
            />
          </label>
          <label>
            Importe (S/)
            <input
              name="importe"
              type="number"
              min="0.01"
              step="0.01"
              required
              defaultValue={v.importe ?? ""}
            />
          </label>
          <label>
            Concepto
            <input
              name="concepto"
              required
              minLength={3}
              maxLength={200}
              defaultValue={v.concepto ?? ""}
            />
          </label>
          <label>
            Número de operación (opcional)
            <input
              name="operacion"
              maxLength={100}
              defaultValue={v.operacion ?? ""}
            />
          </label>
        </>
      )}
    </Formulario>
  );
}

export function FormularioVincular({
  intento,
  origen,
  operacion,
  cuentas,
}: {
  intento: string;
  origen: string;
  operacion: string;
  cuentas: { id: string; nombre: string; banco: string }[];
}) {
  const [id] = useState(intento);
  return (
    <Formulario
      accion={vincularOperacion}
      boton="Llevar a la cuenta"
      enviando="Guardando…"
      className="erp-form flex flex-wrap items-end gap-2"
    >
      {(v) => (
        <>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="origen" value={origen} />
          <input type="hidden" name="operacion" value={operacion} />
          <label>
            Cuenta
            <select name="cuenta" required defaultValue={v.cuenta ?? ""}>
              <option value="">Elige la cuenta</option>
              {cuentas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.banco} · {c.nombre}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </Formulario>
  );
}

export function FormularioAnular({
  movimiento,
  volver,
}: {
  movimiento: string;
  volver: string;
}) {
  return (
    <Formulario
      accion={anularMovimientoBanco}
      boton="Anular movimiento"
      enviando="Anulando…"
    >
      {(v) => (
        <>
          <input type="hidden" name="id" value={movimiento} />
          <input type="hidden" name="volver" value={volver} />
          <label>
            Motivo de la anulación
            <input
              name="motivo"
              required
              minLength={3}
              maxLength={240}
              defaultValue={v.motivo ?? ""}
            />
          </label>
        </>
      )}
    </Formulario>
  );
}

export function FormularioConciliacion({
  intento,
  cuenta,
  mes,
}: {
  intento: string;
  cuenta: string;
  mes: string;
}) {
  const [id] = useState(intento);
  return (
    <Formulario
      accion={registrarConciliacion}
      boton="Registrar conciliación"
      enviando="Guardando…"
    >
      {(v) => (
        <>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="cuenta" value={cuenta} />
          <label>
            Mes
            <input
              name="mes"
              type="month"
              required
              defaultValue={v.mes ?? mes}
            />
          </label>
          <label>
            Saldo según el extracto al cierre del mes (S/)
            <input
              name="saldo"
              inputMode="decimal"
              required
              defaultValue={v.saldo ?? ""}
            />
          </label>
          <label>
            Observación (obligatoria si hay diferencia)
            <input
              name="observacion"
              maxLength={240}
              defaultValue={v.observacion ?? ""}
            />
          </label>
        </>
      )}
    </Formulario>
  );
}
