"use client";

import { useActionState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import type { PuntoAdicional } from "@/lib/sistema/actas";
import type { Transicion } from "@/lib/sistema/orden-trabajo";
import { FormularioActa, type InicialActa } from "../formulario-acta";
import {
  encolar,
  nuevaOperacion,
  sinSenal,
} from "@/lib/sistema/cola-sin-conexion";
import {
  actualizarDiasGracia,
  actualizarIngresoOrden,
  agregarNotaOrden,
  anularPiezaRetirada,
  asignarMecanicosOrden,
  guardarPuntoCalidad,
  registrarControlCalidad,
  registrarPiezaRetirada,
  cambiarEstadoOrden,
  cancelarOrden,
  retirarVehiculoCancelado,
  ubicarOrden,
  type EstadoOrden,
} from "./actions";

const inicial: EstadoOrden = { error: "", ok: "", valores: null, intento: 0 };

/** Botones de cambio de estado; los que exigen nota abren un campo antes de confirmar. */
export function CambiarEstadoOrden({
  visita,
  orden,
  transiciones,
}: {
  visita: string;
  orden: string;
  transiciones: Transicion[];
}) {
  const [estado, action, pending] = useActionState(cambiarEstadoOrden, inicial);
  if (!transiciones.length) return null;
  return (
    <div className="mt-3">
      <div className="erp-acciones-desplegables">
        {transiciones.map((t) =>
          t.nota ? (
            <Desplegable
              key={t.estado}
              etiqueta={t.boton}
              etiquetaAbierta="Cancelar"
            >
              <form action={action} className="erp-form erp-fields">
                <input type="hidden" name="visita" value={visita} />
                <input type="hidden" name="orden" value={orden} />
                <input type="hidden" name="estado" value={t.estado} />
                <label>
                  {t.nota}
                  <textarea
                    name="nota"
                    required
                    minLength={2}
                    maxLength={500}
                    defaultValue={
                      estado.valores?.estado === t.estado
                        ? estado.valores.nota
                        : ""
                    }
                  />
                </label>
                <button className="btn" disabled={pending}>
                  {pending ? "Guardando…" : "Confirmar"}
                </button>
              </form>
            </Desplegable>
          ) : (
            <form action={action} key={t.estado}>
              <input type="hidden" name="visita" value={visita} />
              <input type="hidden" name="orden" value={orden} />
              <input type="hidden" name="estado" value={t.estado} />
              <button className="btn" disabled={pending}>
                {t.boton}
              </button>
            </form>
          ),
        )}
      </div>
      <Mensajes estado={estado} />
    </div>
  );
}

export function AsignarOrden({
  visita,
  orden,
  mecanicos,
  asignados,
  responsable,
  bahias,
  bahia,
  fechaPrometida,
}: {
  visita: string;
  orden: string;
  mecanicos: { id: string; nombre: string }[];
  asignados: string[];
  responsable: string | null;
  bahias: { id: string; nombre: string; ocupada: string | null }[];
  bahia: string | null;
  fechaPrometida: string;
}) {
  const [asignacion, asignar, asignando] = useActionState(
    asignarMecanicosOrden,
    inicial,
  );
  const [ubicacion, ubicar, ubicando] = useActionState(ubicarOrden, inicial);
  return (
    <Desplegable
      etiqueta="Mecánicos, bahía y fecha prometida"
      etiquetaAbierta="Cerrar"
    >
      <form
        key={"m" + asignacion.intento}
        action={asignar}
        className="erp-form erp-fields"
      >
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="orden" value={orden} />
        <fieldset className="erp-acta-span">
          <legend>Mecánicos asignados (marca al responsable)</legend>
          {mecanicos.length === 0 && (
            <p className="erp-muted">No hay mecánicos activos.</p>
          )}
          {mecanicos.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="mecanicos"
                  value={m.id}
                  defaultChecked={asignados.includes(m.id)}
                />
                {m.nombre}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="responsable"
                  value={m.id}
                  defaultChecked={responsable === m.id}
                />
                Responsable
              </label>
            </div>
          ))}
        </fieldset>
        <button className="btn" disabled={asignando}>
          {asignando ? "Guardando…" : "Guardar mecánicos"}
        </button>
        <Mensajes estado={asignacion} />
      </form>
      <form
        key={"u" + ubicacion.intento}
        action={ubicar}
        className="erp-form erp-fields mt-4"
      >
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="orden" value={orden} />
        <label>
          Bahía o ubicación
          <select
            name="bahia"
            defaultValue={ubicacion.valores?.bahia ?? bahia ?? ""}
          >
            <option value="">Sin asignar</option>
            {bahias.map((b) => (
              <option key={b.id} value={b.id}>
                {b.nombre}
                {b.ocupada ? ` · ocupada por ${b.ocupada}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          Fecha prometida (hora de Lima)
          <input
            type="datetime-local"
            name="fecha_prometida"
            defaultValue={ubicacion.valores?.fecha_prometida ?? fechaPrometida}
          />
        </label>
        <button className="btn" disabled={ubicando}>
          {ubicando ? "Guardando…" : "Guardar ubicación"}
        </button>
        <Mensajes estado={ubicacion} />
      </form>
    </Desplegable>
  );
}

export function ControlCalidad({
  visita,
  orden,
  puntos,
}: {
  visita: string;
  orden: string;
  puntos: { id: string; descripcion: string }[];
}) {
  const [estado, action, pending] = useActionState(
    registrarControlCalidad,
    inicial,
  );
  const v = estado.valores;
  return (
    <Desplegable
      etiqueta="Registrar control de calidad"
      etiquetaAbierta="Cerrar"
      panel
    >
      <form
        key={estado.intento}
        action={action}
        className="erp-form erp-fields"
      >
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="orden" value={orden} />
        {puntos.map((p) => (
          <fieldset key={p.id} className="erp-acta-span">
            <input type="hidden" name={"punto_" + p.id} value="1" />
            <legend>{p.descripcion}</legend>
            <div className="erp-opciones" role="radiogroup">
              <label>
                <input
                  type="radio"
                  name={"ok_" + p.id}
                  value="si"
                  required
                  defaultChecked={v?.["ok_" + p.id] === "si"}
                />{" "}
                Conforme
              </label>
              <label>
                <input
                  type="radio"
                  name={"ok_" + p.id}
                  value="no"
                  defaultChecked={v?.["ok_" + p.id] === "no"}
                />{" "}
                Observado
              </label>
            </div>
            <input
              name={"nota_" + p.id}
              maxLength={300}
              placeholder="Qué falla (obligatorio si está observado)"
              aria-label={"Nota de " + p.descripcion}
              defaultValue={v?.["nota_" + p.id] ?? ""}
            />
          </fieldset>
        ))}
        <label className="erp-acta-span">
          Observación general
          <textarea
            name="observacion"
            maxLength={500}
            defaultValue={v?.observacion ?? ""}
          />
        </label>
        <label className="erp-acta-span flex items-center gap-2">
          <input type="checkbox" name="firma" value="si" required /> Firmo como
          responsable del control: revisé el vehículo punto por punto.
        </label>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Registrar control"}
        </button>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function PuntoCalidad({
  punto,
}: {
  punto?: { id: string; descripcion: string; orden: number; activo: boolean };
}) {
  const [estado, action, pending] = useActionState(
    guardarPuntoCalidad,
    inicial,
  );
  const v = estado.valores;
  return (
    <form key={estado.intento} action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={punto?.id ?? ""} />
      <label>
        Punto de control
        <input
          name="descripcion"
          required
          minLength={3}
          maxLength={160}
          defaultValue={v?.descripcion ?? punto?.descripcion ?? ""}
        />
      </label>
      <label>
        Orden
        <input
          name="orden"
          type="number"
          min={0}
          max={999}
          required
          defaultValue={v?.orden ?? punto?.orden ?? 0}
        />
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          name="activo"
          value="si"
          defaultChecked={punto ? punto.activo : true}
        />{" "}
        Activo
      </label>
      <button className="btn btn-outline" disabled={pending}>
        {punto ? "Guardar" : "Agregar punto"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

export function RegistrarPieza({
  visita,
  orden,
}: {
  visita: string;
  orden: string;
}) {
  const [estado, action, pending] = useActionState(
    registrarPiezaRetirada,
    inicial,
  );
  const v = estado.valores;
  return (
    <Desplegable etiqueta="Registrar pieza retirada" etiquetaAbierta="Cerrar">
      <form
        key={estado.intento}
        action={action}
        className="erp-form erp-fields"
      >
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="orden" value={orden} />
        <label>
          Descripción
          <input
            name="descripcion"
            required
            minLength={2}
            maxLength={240}
            defaultValue={v?.descripcion ?? ""}
          />
        </label>
        <label>
          Cantidad
          <input
            name="cantidad"
            inputMode="decimal"
            required
            pattern="\d{1,4}(\.\d{1,3})?"
            defaultValue={v?.cantidad ?? "1"}
          />
        </label>
        <label>
          Unidad
          <input
            name="unidad"
            maxLength={12}
            defaultValue={v?.unidad ?? "unidad"}
          />
        </label>
        <label>
          ¿El cliente se la lleva?
          <select
            name="cliente_se_lleva"
            required
            defaultValue={v?.cliente_se_lleva ?? ""}
          >
            <option value="">Selecciona</option>
            <option value="si">Sí, se la lleva</option>
            <option value="no">No, queda en el taller</option>
          </select>
        </label>
        <label>
          Observación
          <input
            name="observacion"
            maxLength={300}
            defaultValue={v?.observacion ?? ""}
          />
        </label>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Registrar pieza"}
        </button>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function AnularPieza({
  visita,
  pieza,
}: {
  visita: string;
  pieza: string;
}) {
  const [estado, action, pending] = useActionState(
    anularPiezaRetirada,
    inicial,
  );
  return (
    <Desplegable etiqueta="Anular" etiquetaAbierta="No anular">
      <form action={action} className="erp-form erp-fields">
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="pieza" value={pieza} />
        <label>
          Motivo
          <input name="motivo" required minLength={3} maxLength={240} />
        </label>
        <button className="btn" disabled={pending}>
          Confirmar
        </button>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function DiasGracia({ dias }: { dias: number }) {
  const [estado, action, pending] = useActionState(
    actualizarDiasGracia,
    inicial,
  );
  return (
    <Desplegable
      etiqueta={`Días de gracia para recoger: ${dias}`}
      etiquetaAbierta="Cerrar"
    >
      <form
        key={estado.intento}
        action={action}
        className="erp-form erp-fields"
      >
        <label>
          Días de gracia (0 a 60)
          <input
            type="number"
            name="dias"
            min={0}
            max={60}
            required
            defaultValue={estado.valores?.dias ?? dias}
          />
        </label>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar"}
        </button>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function AgregarNotaOrden({
  visita,
  orden,
  usuario,
  placa,
}: {
  visita: string;
  orden: string;
  /** Vista del mecánico (PT-30.2): sin señal, la nota se guarda en el celular. */
  usuario?: string;
  placa?: string;
}) {
  const [estado, action, pending] = useActionState(
    async (previo: EstadoOrden, form: FormData) => {
      const nota = String(form.get("nota") ?? "").trim();
      const guardarLocal = async (): Promise<EstadoOrden> => {
        const siguiente = { ...previo, intento: previo.intento + 1 };
        try {
          await encolar(
            nuevaOperacion({
              usuario: usuario!,
              tipo: "nota",
              tarea: null,
              orden,
              texto: nota,
              descripcion: `Nota en ${placa ?? "la orden"}`,
            }),
          );
          return {
            ...siguiente,
            error: "",
            ok: "Nota guardada en el celular; se enviará al volver la señal.",
            valores: null,
          };
        } catch {
          return {
            ...siguiente,
            ok: "",
            error: "No hay señal y no se pudo guardar la nota en el celular.",
            valores: { nota },
          };
        }
      };
      const offline = !!usuario && nota.length >= 2 && nota.length <= 500;
      if (offline && sinSenal()) return guardarLocal();
      try {
        return await agregarNotaOrden(previo, form);
      } catch (e) {
        if (offline) return guardarLocal();
        throw e;
      }
    },
    inicial,
  );
  return (
    <form
      key={estado.intento}
      action={action}
      className="erp-form erp-fields mt-3"
    >
      <input type="hidden" name="visita" value={visita} />
      <input type="hidden" name="orden" value={orden} />
      <label>
        Agregar nota
        <textarea
          name="nota"
          required
          minLength={2}
          maxLength={500}
          defaultValue={estado.valores?.nota ?? ""}
        />
      </label>
      <button className="btn btn-outline" disabled={pending}>
        {pending ? "Guardando…" : "Guardar nota"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

export function CancelarOrden({
  visita,
  orden,
}: {
  visita: string;
  orden: string;
}) {
  const [estado, action, pending] = useActionState(cancelarOrden, inicial);
  return (
    <Desplegable etiqueta="Cancelar la orden" etiquetaAbierta="No cancelar">
      <p className="erp-muted text-sm">
        La cotización deja de estar vigente y el vehículo queda listo para salir
        sin cobro, con su acta de salida.
      </p>
      <form
        key={estado.intento}
        action={action}
        className="erp-form erp-fields"
      >
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="orden" value={orden} />
        <label>
          Motivo de la cancelación
          <textarea
            name="motivo"
            required
            minLength={3}
            maxLength={240}
            defaultValue={estado.valores?.motivo ?? ""}
          />
        </label>
        <button className="btn" disabled={pending}>
          {pending ? "Cancelando…" : "Confirmar cancelación"}
        </button>
      </form>
      <Mensajes estado={estado} />
    </Desplegable>
  );
}

export function RetirarVehiculoCancelado({
  visita,
  kilometraje,
  inicialActa,
  adicionales,
}: {
  visita: string;
  kilometraje: number;
  inicialActa: InicialActa;
  adicionales: PuntoAdicional[];
}) {
  return (
    <Desplegable
      panel
      etiqueta="Registrar la salida del vehículo"
      etiquetaAbierta="Cancelar"
    >
      <p className="erp-muted text-sm">
        Revisa el vehículo con quien lo recibe. Se genera el acta de salida con
        el motivo de la cancelación.
      </p>
      <FormularioActa
        accion={retirarVehiculoCancelado}
        tipo="salida"
        ocultos={{ visita }}
        inicial={{ ...inicialActa, kilometraje }}
        kilometrajeMinimo={kilometraje}
        adicionales={adicionales}
        boton="Generar acta de salida"
      />
    </Desplegable>
  );
}

export function Mensajes({ estado }: { estado: EstadoOrden }) {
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

export function EditarIngresoOrden({
  visita,
  orden,
  motivo,
  problemas,
}: {
  visita: string;
  orden: string;
  motivo: string | null;
  problemas: string | null;
}) {
  const [estado, action, pending] = useActionState(
    actualizarIngresoOrden,
    inicial,
  );
  const v = estado.valores;
  return (
    <Desplegable
      etiqueta={
        motivo ? "Corregir motivo de ingreso" : "Registrar motivo de ingreso"
      }
      etiquetaAbierta="Cancelar"
    >
      <form
        key={estado.intento}
        action={action}
        className="erp-form erp-fields"
      >
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="orden" value={orden} />
        <label>
          Motivo de ingreso
          <textarea
            name="motivo_ingreso"
            required
            minLength={3}
            maxLength={500}
            defaultValue={v?.motivo_ingreso ?? motivo ?? ""}
          />
        </label>
        <label>
          Problemas que reporta el cliente
          <textarea
            name="problemas_reportados"
            maxLength={2000}
            defaultValue={v?.problemas_reportados ?? problemas ?? ""}
          />
        </label>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar"}
        </button>
      </form>
      <Mensajes estado={estado} />
    </Desplegable>
  );
}
