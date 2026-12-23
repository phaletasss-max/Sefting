"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Desplegable } from "@/components/sistema/desplegable";
import {
  plantillasAsiento,
  tiposAsiento,
  type MovimientoClasificable,
  type TipoAsiento,
} from "@/lib/sistema/contabilidad";
import { nombrePeriodo } from "@/lib/sistema/regimen";
import {
  anularAsiento,
  asignarCuenta,
  cerrarPeriodo,
  clasificarOperacion,
  guardarCuenta,
  guardarRegla,
  reabrirPeriodo,
  registrarAsiento,
  type EstadoContable,
} from "./actions";

type Accion = (
  previo: EstadoContable,
  form: FormData,
) => Promise<EstadoContable>;
type Cuenta = { codigo: string; nombre: string };

/** Formulario que conserva lo escrito si se rechaza el envío y avisa el resultado. */
function Formulario({
  accion,
  boton,
  secundario,
  desactivado,
  children,
}: {
  accion: Accion;
  boton: string;
  secundario?: boolean;
  desactivado?: boolean;
  children: (valores: Record<string, string>) => ReactNode;
}) {
  const [estado, action, pendiente] = useActionState(accion, {});
  const valores = estado.valores ?? {};
  return (
    <form
      action={action}
      className="erp-form erp-inline-form"
      key={JSON.stringify(valores)}
    >
      {children(valores)}
      <button
        className={secundario ? "btn btn-outline" : "btn"}
        disabled={pendiente || desactivado}
      >
        {pendiente ? "Guardando…" : boton}
      </button>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.aviso && (
        <p className="erp-muted text-sm" role="status">
          {estado.aviso}
        </p>
      )}
    </form>
  );
}

function SelectorCuenta({
  cuentas,
  valor,
  etiqueta,
}: {
  cuentas: Cuenta[];
  valor?: string;
  etiqueta: string;
}) {
  return (
    <select
      name="cuenta"
      required
      aria-label={etiqueta}
      defaultValue={valor ?? ""}
    >
      <option value="" disabled>
        Elige una cuenta
      </option>
      {cuentas.map((c) => (
        <option key={c.codigo} value={c.codigo}>
          {c.codigo} · {c.nombre}
        </option>
      ))}
    </select>
  );
}

const campoMotivo = (valor?: string) => (
  <label>
    Motivo
    <input
      name="motivo"
      required
      minLength={3}
      maxLength={240}
      defaultValue={valor}
    />
  </label>
);

export function CerrarPeriodo({
  periodo,
  bloqueos,
}: {
  periodo: string;
  bloqueos: number;
}) {
  return (
    <div className="mt-4">
      <p className="erp-muted text-sm">
        {bloqueos > 0
          ? "Resuelve los puntos pendientes para cerrar. Los marcados «Revisar» no lo impiden."
          : "Al cerrar se guarda una copia del libro diario que ya no cambia, aunque después se corrijan operaciones."}
      </p>
      <Formulario
        accion={cerrarPeriodo}
        boton={`Cerrar ${nombrePeriodo(periodo)}`}
        desactivado={bloqueos > 0}
      >
        {() => <input type="hidden" name="periodo" value={periodo} />}
      </Formulario>
    </div>
  );
}

export function ReabrirPeriodo({ periodo }: { periodo: string }) {
  return (
    <Desplegable etiqueta="Reabrir el mes" className="mt-4">
      <Formulario accion={reabrirPeriodo} boton="Reabrir" secundario>
        {(v) => (
          <>
            <input type="hidden" name="periodo" value={periodo} />
            {campoMotivo(v.motivo)}
          </>
        )}
      </Formulario>
    </Desplegable>
  );
}

export function FormularioClasificar({
  movimiento: m,
  cuentas,
}: {
  movimiento: MovimientoClasificable;
  cuentas: Cuenta[];
}) {
  return (
    <Formulario
      accion={clasificarOperacion}
      boton={m.fuente === "pendiente" ? "Clasificar" : "Cambiar"}
      secundario={m.fuente !== "pendiente"}
    >
      {(v) => (
        <>
          <input type="hidden" name="origen" value={m.origen} />
          <input type="hidden" name="id" value={m.id} />
          <input type="hidden" name="naturaleza" value={m.naturaleza} />
          <label>
            Cuenta
            <SelectorCuenta
              cuentas={cuentas}
              etiqueta={`Cuenta de ${m.concepto}`}
              valor={
                v.cuenta ?? (m.fuente === "pendiente" ? undefined : m.cuenta)
              }
            />
          </label>
          <label>
            Aplicar siempre que diga (opcional)
            <input
              name="palabra"
              maxLength={60}
              placeholder="ej. limpieza"
              defaultValue={v.palabra}
            />
          </label>
          {m.naturaleza === "egreso" && (
            <label>
              <input
                type="checkbox"
                name="con_igv"
                value="si"
                defaultChecked={v.id ? v.con_igv === "si" : m.con_igv}
              />
              Tiene factura: separar el IGV
            </label>
          )}
        </>
      )}
    </Formulario>
  );
}

export function FormularioAnularAsiento({ id }: { id: string }) {
  return (
    <Desplegable etiqueta="Anular">
      <Formulario accion={anularAsiento} boton="Anular asiento" secundario>
        {(v) => (
          <>
            <input type="hidden" name="id" value={id} />
            {campoMotivo(v.motivo)}
          </>
        )}
      </Formulario>
    </Desplegable>
  );
}

const campoActiva = (valor: string | undefined, activa = true) => (
  <label>
    Estado
    <select name="activa" defaultValue={valor ?? (activa ? "si" : "no")}>
      <option value="si">Activa</option>
      <option value="no">Inactiva</option>
    </select>
  </label>
);

export function FormularioCuentaContable() {
  return (
    <Formulario accion={guardarCuenta} boton="Guardar cuenta">
      {(v) => (
        <>
          <label>
            Código
            <input
              name="codigo"
              required
              inputMode="numeric"
              maxLength={12}
              defaultValue={v.codigo}
            />
          </label>
          <label>
            Nombre
            <input
              name="nombre"
              required
              minLength={3}
              maxLength={120}
              defaultValue={v.nombre}
            />
          </label>
          {campoActiva(v.activa)}
        </>
      )}
    </Formulario>
  );
}

export function FormularioCuentaOperacion({
  clave,
  descripcion,
  cuenta,
  cuentas,
}: {
  clave: string;
  descripcion: string;
  cuenta: string;
  cuentas: Cuenta[];
}) {
  return (
    <Formulario accion={asignarCuenta} boton="Guardar" secundario>
      {(v) => (
        <>
          <input type="hidden" name="clave" value={clave} />
          <label>
            Cuenta
            <SelectorCuenta
              cuentas={cuentas}
              etiqueta={descripcion}
              valor={v.cuenta ?? cuenta}
            />
          </label>
        </>
      )}
    </Formulario>
  );
}

export function FormularioRegla({
  cuentas,
  regla,
}: {
  cuentas: Cuenta[];
  regla?: {
    patron: string;
    naturaleza: string;
    cuenta: string;
    activa: boolean;
  };
}) {
  return (
    <Formulario
      accion={guardarRegla}
      boton={regla ? "Guardar" : "Agregar regla"}
      secundario={Boolean(regla)}
    >
      {(v) => (
        <>
          {regla ? (
            <>
              <input type="hidden" name="patron" value={regla.patron} />
              <input type="hidden" name="naturaleza" value={regla.naturaleza} />
            </>
          ) : (
            <>
              <label>
                Si el concepto dice
                <input
                  name="patron"
                  required
                  minLength={3}
                  maxLength={60}
                  defaultValue={v.patron}
                />
              </label>
              <label>
                Tipo
                <select name="naturaleza" defaultValue={v.naturaleza}>
                  <option value="egreso">Egreso</option>
                  <option value="ingreso">Ingreso</option>
                </select>
              </label>
            </>
          )}
          <label>
            Cuenta
            <SelectorCuenta
              cuentas={cuentas}
              etiqueta="Cuenta de la regla"
              valor={v.cuenta ?? regla?.cuenta}
            />
          </label>
          {campoActiva(v.activa, regla?.activa)}
        </>
      )}
    </Formulario>
  );
}

type Importes = { cuenta: string; debe: string; haber: string };
type Linea = Importes & { clave: number };
export type AsientoInicial = {
  tipo: TipoAsiento;
  glosa: string;
  lineas: Importes[];
};
const vacia: Importes = { cuenta: "", debe: "", haber: "" };
const numerar = (l: Importes[]) => l.map((x, i) => ({ ...x, clave: i }));
const centimos = (v: string) => {
  const n = Number(v.trim().replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const mostrar = (c: number) =>
  (c / 100).toLocaleString("es-PE", { minimumFractionDigits: 2 });

export function FormularioAsiento({
  intento,
  fecha,
  cuentas,
  inicial,
}: {
  intento: string;
  fecha: string;
  cuentas: Cuenta[];
  inicial?: AsientoInicial;
}) {
  const [estado, action, pendiente] = useActionState(registrarAsiento, {});
  // El intento se fija al abrir: reenviar no duplica el asiento.
  const [id] = useState(intento);
  const [dia, setDia] = useState(fecha);
  const [tipo, setTipo] = useState<TipoAsiento>(inicial?.tipo ?? "ajuste");
  const [glosa, setGlosa] = useState(inicial?.glosa ?? "");
  const [lineas, setLineas] = useState<Linea[]>(() =>
    numerar(inicial?.lineas ?? [vacia, vacia]),
  );
  const debe = lineas.reduce((s, l) => s + centimos(l.debe), 0);
  const haber = lineas.reduce((s, l) => s + centimos(l.haber), 0);
  const cambiar = (clave: number, cambio: Partial<Linea>) =>
    setLineas((ls) =>
      ls.map((l) => (l.clave === clave ? { ...l, ...cambio } : l)),
    );
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <div className="erp-inline-form">
        <label>
          Empezar con
          <select
            defaultValue=""
            onChange={(e) => {
              const p = plantillasAsiento.find((x) => x.id === e.target.value);
              if (!p) return;
              setTipo(p.tipo);
              setGlosa(p.glosa);
              setLineas(
                numerar(p.lineas.map((cuenta) => ({ ...vacia, cuenta }))),
              );
            }}
          >
            <option value="">Asiento en blanco</option>
            {plantillasAsiento.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          Fecha
          <input
            type="date"
            name="fecha"
            required
            value={dia}
            onChange={(e) => setDia(e.target.value)}
          />
        </label>
        <label>
          Tipo
          <select
            name="tipo"
            value={tipo}
            onChange={(e) => setTipo(e.target.value as TipoAsiento)}
          >
            {Object.entries(tiposAsiento).map(([k, nombre]) => (
              <option key={k} value={k}>
                {nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          Glosa
          <input
            name="glosa"
            required
            minLength={3}
            maxLength={200}
            value={glosa}
            onChange={(e) => setGlosa(e.target.value)}
          />
        </label>
      </div>
      <fieldset className="erp-lineas-asiento mt-4">
        <legend className="sr-only">Líneas del asiento</legend>
        {lineas.map((l, i) => (
          <div key={l.clave}>
            <label>
              Cuenta
              <select
                name="cuenta"
                required={Boolean(l.debe || l.haber)}
                value={l.cuenta}
                onChange={(e) => cambiar(l.clave, { cuenta: e.target.value })}
              >
                <option value="">Elige una cuenta</option>
                {cuentas.map((c) => (
                  <option key={c.codigo} value={c.codigo}>
                    {c.codigo} · {c.nombre}
                  </option>
                ))}
              </select>
            </label>
            {(["debe", "haber"] as const).map((lado) => (
              <label key={lado}>
                {lado === "debe" ? "Debe" : "Haber"}
                <input
                  name={lado}
                  inputMode="decimal"
                  value={l[lado]}
                  onChange={(e) =>
                    cambiar(l.clave, {
                      debe: "",
                      haber: "",
                      [lado]: e.target.value,
                    })
                  }
                />
              </label>
            ))}
            <button
              type="button"
              className="erp-icon"
              aria-label={`Quitar línea ${i + 1}`}
              disabled={lineas.length <= 2}
              onClick={() =>
                setLineas((ls) => ls.filter((x) => x.clave !== l.clave))
              }
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
      </fieldset>
      <div className="erp-barra mt-3">
        <button
          type="button"
          className="btn btn-outline"
          disabled={lineas.length >= 60}
          onClick={() =>
            setLineas((ls) => [
              ...ls,
              { ...vacia, clave: Math.max(...ls.map((l) => l.clave)) + 1 },
            ])
          }
        >
          <Plus size={16} aria-hidden="true" />
          Agregar línea
        </button>
        <span role="status">
          Debe {mostrar(debe)} · Haber {mostrar(haber)}
          {debe !== haber && ` · Diferencia ${mostrar(Math.abs(debe - haber))}`}
        </span>
        <button
          className="btn"
          disabled={pendiente || debe === 0 || debe !== haber}
        >
          {pendiente ? "Guardando…" : "Registrar asiento"}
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
