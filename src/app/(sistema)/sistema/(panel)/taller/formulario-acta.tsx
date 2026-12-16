"use client";

import { useActionState } from "react";
import { InspeccionDanos } from "./inspeccion-danos";
import { CapturaFotos } from "./captura-fotos";
import { SiguienteMantenimiento } from "./siguiente-mantenimiento";
import type { PropuestaMantenimiento } from "@/lib/sistema/mantenimiento-propuesta";
import { fotosDesdeFormulario } from "@/lib/sistema/evidencias";
import { validarDanos, type DanoVehiculo } from "@/lib/sistema/danos-vehiculo";
import {
  calidadesFirmante,
  estadoActaInicial,
  estadosRevision,
  nivelesCombustible,
  puntosDe,
  type EstadoActa,
  type PuntoAdicional,
  type Revision,
} from "@/lib/sistema/actas";

export type InicialActa = {
  kilometraje?: number;
  combustible?: string | null;
  revision?: Revision | null;
  firmante_nombre?: string | null;
  firmante_documento?: string | null;
  firmante_calidad?: string | null;
};

/** Fotos del acta (PT-16): vehículo dueño de las rutas y fotos del ingreso para comparar. */
export type EvidenciaActa = {
  vehiculo: string;
  obligatorias: boolean;
  comparar?: { tipo: string; ruta: string }[];
};

/**
 * Formulario de un acta de ingreso o de salida.
 * «modo»: ingreso (recepción preliminar: sin revisión, daños, firmante ni firmas, que se
 * registran al emitir el acta tras la autorización), salida normal, retiro sin trabajo (pide el
 * motivo) o completar un acta ya registrada (sin kilometraje ni observaciones).
 */
export function FormularioActa({
  accion,
  tipo,
  modo = tipo,
  ocultos,
  inicial = {},
  kilometrajeMinimo = 0,
  boton,
  adicionales = [],
  evidencia,
  mantenimiento,
}: {
  accion: (estado: EstadoActa, form: FormData) => Promise<EstadoActa>;
  tipo: "ingreso" | "salida";
  modo?: "ingreso" | "salida" | "retiro" | "completar";
  ocultos: Record<string, string>;
  inicial?: InicialActa;
  kilometrajeMinimo?: number;
  boton: string;
  /** Puntos agregados en Configuración → Catálogos (`puntosAdicionalesActa`). */
  adicionales?: PuntoAdicional[];
  evidencia?: EvidenciaActa;
  /** PT-17.1: siguiente mantenimiento propuesto al entregar. */
  mantenimiento?: { propuesta: PropuestaMantenimiento | null };
}) {
  const [estado, action, pending] = useActionState(accion, estadoActaInicial);
  const v = estado.valores;
  const valor = (nombre: string, otro?: string | number | null) =>
    v?.[nombre] ?? (otro == null ? "" : String(otro));
  let danos = inicial.revision?.danos ?? [];
  try {
    if (v?.danos !== undefined) danos = validarDanos(JSON.parse(v.danos));
  } catch {
    /* conserva la revisión anterior */
  }
  let borrador: (DanoVehiculo & { indice: number | null }) | undefined;
  try {
    if (v?.dano_borrador) {
      const d = JSON.parse(v.dano_borrador);
      const [validado] = validarDanos([d]);
      borrador = {
        ...validado,
        indice:
          Number.isInteger(d.indice) && d.indice >= 0 && d.indice < danos.length
            ? d.indice
            : null,
      };
    }
  } catch {
    /* error de validación */
  }
  const fotosPrevias = evidencia
    ? fotosDesdeFormulario(v?.fotos, evidencia.vehiculo)
    : null;
  const salida = tipo === "salida";
  const quien = salida ? "recibe" : "entrega";
  // PT-20/21: la recepción no emite el acta de ingreso.
  const recepcion = modo === "ingreso";

  return (
    <form
      key={estado.intento}
      action={action}
      className="erp-form erp-fields erp-acta"
    >
      {Object.entries(ocultos).map(([nombre, contenido]) => (
        <input key={nombre} type="hidden" name={nombre} value={contenido} />
      ))}
      {modo === "retiro" && (
        <label className="erp-acta-span">
          Motivo del retiro
          <textarea
            name="motivo"
            required
            minLength={3}
            maxLength={240}
            defaultValue={valor("motivo")}
          />
        </label>
      )}
      {modo === "ingreso" && (
        <>
          <label className="erp-acta-span">
            Motivo de ingreso
            <textarea
              name="motivo_ingreso"
              required
              minLength={3}
              maxLength={500}
              defaultValue={valor("motivo_ingreso")}
            />
          </label>
          <label className="erp-acta-span">
            Problemas que reporta el cliente
            <textarea
              name="problemas_reportados"
              maxLength={2000}
              defaultValue={valor("problemas_reportados")}
            />
          </label>
        </>
      )}
      {modo !== "completar" && (
        <label>
          {salida ? "Kilometraje de salida" : "Kilometraje de ingreso"}
          <input
            name="kilometraje"
            type="number"
            inputMode="numeric"
            min={kilometrajeMinimo}
            defaultValue={valor("kilometraje", inicial.kilometraje)}
            required
          />
        </label>
      )}
      <label>
        Combustible
        <select
          name="combustible"
          defaultValue={valor("combustible", inicial.combustible ?? "1/2")}
          required
        >
          {nivelesCombustible.map((nivel) => (
            <option key={nivel} value={nivel}>
              {nivel === "vacío"
                ? "Vacío (reserva)"
                : nivel === "lleno"
                  ? "Lleno"
                  : nivel}
            </option>
          ))}
        </select>
      </label>
      {!recepcion && (
        <label>
          Llaves entregadas
          <input
            name="llaves"
            type="number"
            inputMode="numeric"
            min={0}
            max={99}
            defaultValue={valor("llaves", inicial.revision?.llaves)}
          />
        </label>
      )}

      {recepcion ? (
        <p className="erp-muted text-sm erp-acta-span">
          Esto registra la recepción preliminar para el diagnóstico. El acta de
          ingreso (estado de cada punto, daños, llaves y firmas) se emite desde
          la visita cuando el cliente autorice la cotización. Las fotos dejan
          constancia del estado del vehículo al recibirlo.
        </p>
      ) : (
        <>
          <fieldset className="erp-acta-span erp-acta-grupo">
            <legend>
              {salida
                ? "Estado del vehículo al entregarlo"
                : "Estado del vehículo al recibirlo"}
            </legend>
            <p className="erp-muted text-sm erp-acta-span">
              Marca «Con daño» o «Falta» en lo que corresponda y descríbelo
              abajo
              {salida && inicial.revision
                ? "; viene marcado como estaba al ingreso"
                : ""}
              .
            </p>
            <input
              type="hidden"
              name="revision_adicionales"
              value={JSON.stringify(adicionales)}
            />
            <div className="erp-table-wrap erp-acta-span">
              <table className="erp-revision">
                <thead>
                  <tr>
                    <th scope="col">Punto</th>
                    {estadosRevision.map(([clave, etiqueta]) => (
                      <th scope="col" key={clave}>
                        {etiqueta}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {puntosDe(null, adicionales).map(([clave, etiqueta]) => {
                    const marcado = valor(
                      `revision_${clave}`,
                      inicial.revision?.items[clave] ?? "bien",
                    );
                    return (
                      <tr key={clave}>
                        <th scope="row">{etiqueta}</th>
                        {estadosRevision.map(([estadoPunto, nombreEstado]) => (
                          <td key={estadoPunto}>
                            <input
                              type="radio"
                              name={`revision_${clave}`}
                              value={estadoPunto}
                              defaultChecked={marcado === estadoPunto}
                              aria-label={`${etiqueta}: ${nombreEstado}`}
                              required
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <label className="erp-acta-span">
              Daños y faltantes
              <textarea
                name="detalle"
                maxLength={1000}
                placeholder="Ej.: rayón en la puerta trasera izquierda; falta el aro delantero derecho"
                defaultValue={valor("detalle", inicial.revision?.detalle)}
              />
            </label>
            <label className="erp-acta-span">
              Objetos y documentos que quedan en el vehículo
              <input
                name="objetos"
                maxLength={500}
                placeholder="Ej.: tarjeta de propiedad, SOAT, botiquín"
                defaultValue={valor("objetos", inicial.revision?.objetos)}
              />
            </label>
          </fieldset>

          <InspeccionDanos inicial={danos} borrador={borrador} />
        </>
      )}
      {evidencia && (
        <CapturaFotos
          vehiculo={evidencia.vehiculo}
          obligatorias={evidencia.obligatorias}
          inicial={fotosPrevias?.ok ? fotosPrevias.fotos : []}
          comparar={evidencia.comparar}
          titulo={
            evidencia.comparar
              ? "Fotos de salida junto a las del ingreso"
              : undefined
          }
        />
      )}
      {!recepcion && (
        <fieldset className="erp-acta-span erp-acta-grupo">
          <legend>Quién {quien} el vehículo por el cliente</legend>
          <label>
            Nombre completo
            <input
              name="firmante_nombre"
              maxLength={120}
              required={salida}
              autoComplete="off"
              defaultValue={valor("firmante_nombre", inicial.firmante_nombre)}
            />
          </label>
          <label>
            DNI o RUC
            <input
              name="firmante_documento"
              maxLength={20}
              inputMode="numeric"
              autoComplete="off"
              defaultValue={valor(
                "firmante_documento",
                inicial.firmante_documento,
              )}
            />
          </label>
          <label>
            En calidad de
            <select
              name="firmante_calidad"
              required={salida}
              defaultValue={valor("firmante_calidad", inicial.firmante_calidad)}
            >
              <option value="">Selecciona</option>
              {calidadesFirmante.map(([clave, etiqueta]) => (
                <option key={clave} value={clave}>
                  {etiqueta}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
      )}

      {salida && (
        <fieldset className="erp-acta-span erp-acta-grupo">
          <legend>Conformidad del cliente</legend>
          <div className="erp-opciones erp-acta-span" role="radiogroup">
            <label>
              <input
                type="radio"
                name="conforme"
                value="si"
                required
                defaultChecked={valor("conforme") === "si"}
              />
              Recibe conforme
            </label>
            <label>
              <input
                type="radio"
                name="conforme"
                value="no"
                defaultChecked={valor("conforme") === "no"}
              />
              Recibe con observaciones
            </label>
          </div>
          <label className="erp-acta-span">
            Observaciones del cliente
            <textarea
              name="observacion_cliente"
              maxLength={500}
              defaultValue={valor("observacion_cliente")}
            />
          </label>
        </fieldset>
      )}

      {mantenimiento && (
        <SiguienteMantenimiento
          propuesta={mantenimiento.propuesta}
          valores={v}
        />
      )}
      {(modo === "ingreso" || modo === "salida") && (
        <label className="erp-acta-span">
          {salida
            ? "Recomendaciones y observaciones de salida"
            : "Solicitud breve del cliente y observaciones"}
          <textarea
            name="observaciones"
            maxLength={2000}
            defaultValue={valor("observaciones")}
          />
        </label>
      )}
      {evidencia && !recepcion && (
        // PT-20: la firma en pantalla se hace después, sobre el documento exacto presentado.
        <p className="erp-muted text-sm erp-acta-span">
          Las firmas en pantalla se registran después de guardar, en la visita,
          sobre el documento que se le muestra al cliente.
        </p>
      )}
      {estado.error && (
        <p className="erp-notice erp-acta-span" role="alert">
          {estado.error}
        </p>
      )}
      <div className="erp-acta-span">
        <button className="btn" disabled={pending}>
          {pending ? "Registrando…" : boton}
        </button>
      </div>
    </form>
  );
}
