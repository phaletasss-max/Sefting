"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import {
  avisoClienteConRuc,
  type ComprobantesPermitidos,
} from "@/lib/sistema/comprobantes-regimen";
import { tiposNotaCredito } from "@/lib/sistema/cpe/pse";
import type { EmisionManual, SerieManual } from "@/lib/sistema/emision-manual";
import {
  cancelarManual,
  corregirManual,
  deshacerManual,
  prepararManual,
  registrarManual,
  registrarNotaManual,
  subirArchivoManual,
  type EstadoManual,
} from "./emision-manual-actions";

const inicial: EstadoManual = { error: "", ok: "", valores: {} };
type Accion = (prev: EstadoManual, form: FormData) => Promise<EstadoManual>;

function Formulario({
  accion,
  venta,
  boton,
  secundario = false,
  children,
}: {
  accion: Accion;
  venta: string;
  boton: string;
  secundario?: boolean;
  children: (valores: Record<string, string>) => ReactNode;
}) {
  const [estado, action, pending] = useActionState(accion, inicial);
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="venta" value={venta} />
      {children(estado.valores)}
      <div className="erp-fila-completa">
        <button
          className={secundario ? "btn btn-outline" : "btn"}
          disabled={pending}
        >
          {pending ? "Guardando…" : boton}
        </button>
      </div>
      {estado.error && (
        <p className="erp-notice erp-fila-completa" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && (
        <p className="erp-fila-completa" role="status">
          {estado.ok}
        </p>
      )}
    </form>
  );
}

function CamposNumeracion({
  factura,
  hoy,
  valores,
  series = [],
}: {
  factura: boolean;
  hoy: string;
  valores: Record<string, string>;
  /** Series para elegir, cada una con el número que sigue. */
  series?: SerieManual[];
}) {
  const inicial =
    valores.serie ?? series[0]?.serie ?? (factura ? "E001" : "EB01");
  const [serie, setSerie] = useState(inicial);
  const [otra, setOtra] = useState(!series.some((s) => s.serie === inicial));
  const siguiente = series.find((s) => s.serie === serie)?.siguiente;
  return (
    <>
      {series.length > 0 && (
        <label>
          Serie
          <select
            value={otra ? "" : serie}
            onChange={(e) => {
              setOtra(!e.target.value);
              setSerie(e.target.value);
            }}
          >
            {series.map((s) => (
              <option key={s.serie} value={s.serie}>
                {s.serie}
                {/^E/.test(s.serie)
                  ? " · portal de SUNAT"
                  : " · sistema propio o proveedor"}
              </option>
            ))}
            <option value="">Otra serie</option>
          </select>
        </label>
      )}
      {otra || !series.length ? (
        <label>
          {series.length ? "Escribe la serie" : "Serie"}
          <input
            name="serie"
            required
            maxLength={4}
            autoCapitalize="characters"
            placeholder={factura ? "F002" : "B002"}
            value={serie}
            onChange={(e) => setSerie(e.target.value.toUpperCase())}
          />
        </label>
      ) : (
        <input type="hidden" name="serie" value={serie} />
      )}
      <label>
        Número
        <input
          key={serie}
          name="numero"
          required
          inputMode="numeric"
          pattern="[0-9]{1,8}"
          maxLength={8}
          defaultValue={valores.serie === serie ? valores.numero : siguiente}
        />
        {siguiente && (
          <small className="erp-muted">
            Sigue el {siguiente}. Si SUNAT dio otro número, escribe el de SUNAT.
          </small>
        )}
      </label>
      <label>
        Fecha de emisión
        <input
          type="date"
          name="fecha"
          required
          max={hoy}
          defaultValue={valores.fecha ?? hoy}
        />
      </label>
    </>
  );
}

function Confirmacion({ children }: { children: ReactNode }) {
  return (
    <label className="erp-fila-completa">
      <input type="checkbox" name="confirmacion" value="1" required />
      {children}
    </label>
  );
}

export function PrepararManual({
  venta,
  cliente,
  documento,
  permitidos,
  credito,
  actual,
}: {
  venta: string;
  cliente: string;
  documento: string | null;
  permitidos: ComprobantesPermitidos;
  credito: boolean;
  /** Comprobante ya preparado que se está corrigiendo. */
  actual?: EmisionManual;
}) {
  const factura = permitidos.permitidos.includes("factura");
  const [tipo, setTipo] = useState<"boleta" | "factura">(
    actual?.tipo ??
      (factura && (credito || documento?.length === 11) ? "factura" : "boleta"),
  );
  const largo = tipo === "factura" ? 11 : 8;
  const previo =
    actual?.tipo === tipo
      ? actual.documento
      : documento?.length === largo
        ? documento
        : "";
  const aviso = avisoClienteConRuc(documento, permitidos.permitidos);
  if (credito && !factura)
    return (
      <p className="erp-notice" role="status">
        La venta al crédito se emite con factura y el régimen actual no la
        permite. Cámbiala a contado para emitir boleta.
      </p>
    );
  return (
    <Formulario
      accion={prepararManual}
      venta={venta}
      boton={actual ? "Guardar cambios" : `Pasar a facturar como ${tipo}`}
      secundario={!!actual}
    >
      {(v) => (
        <>
          {(aviso || (!factura && permitidos.explicacion)) && (
            <p className="erp-notice erp-fila-completa" role="status">
              {aviso ?? permitidos.explicacion}
            </p>
          )}
          <label>
            Tipo
            <select
              name="tipo"
              value={tipo}
              onChange={(e) => setTipo(e.target.value as typeof tipo)}
            >
              {!credito && <option value="boleta">Boleta</option>}
              {factura && <option value="factura">Factura (RUC)</option>}
            </select>
          </label>
          <label>
            {tipo === "factura" ? "Razón social" : "Nombre del cliente"}
            <input
              name="receptor"
              required
              minLength={2}
              maxLength={120}
              defaultValue={v.receptor ?? actual?.receptor ?? cliente}
            />
          </label>
          <label>
            {tipo === "factura" ? "RUC" : "DNI"}
            <input
              key={tipo}
              name="documento"
              required
              inputMode="numeric"
              pattern={`[0-9]{${largo}}`}
              maxLength={largo}
              defaultValue={v.tipo === tipo ? v.documento : previo}
            />
            {tipo === "boleta" && (
              <small className="erp-muted">
                Boleta genérica: 00000000 si el cliente no se identifica (hasta
                S/ 700).
              </small>
            )}
          </label>
          <label>
            Dirección{tipo === "boleta" && " (opcional)"}
            <input
              name="direccion"
              required={tipo === "factura"}
              minLength={tipo === "factura" ? 3 : 0}
              maxLength={200}
              defaultValue={v.direccion ?? actual?.direccion}
            />
          </label>
        </>
      )}
    </Formulario>
  );
}

export function RegistrarManual({
  venta,
  factura,
  hoy,
  series,
}: {
  venta: string;
  factura: boolean;
  hoy: string;
  series: SerieManual[];
}) {
  return (
    <Formulario
      accion={registrarManual}
      venta={venta}
      boton="Registrar comprobante emitido"
    >
      {(v) => (
        <>
          <CamposNumeracion
            factura={factura}
            hoy={hoy}
            valores={v}
            series={series}
          />
          <Confirmacion>
            Ya lo emití en SUNAT y estos son sus datos oficiales.
          </Confirmacion>
        </>
      )}
    </Formulario>
  );
}

export function CancelarManual({ venta }: { venta: string }) {
  return (
    <Desplegable etiqueta="Cancelar preparación" etiquetaAbierta="Cerrar">
      <Formulario
        accion={cancelarManual}
        venta={venta}
        boton="Confirmar cancelación"
        secundario
      >
        {(v) => (
          <label className="erp-fila-completa">
            Motivo
            <input
              name="motivo"
              required
              minLength={3}
              maxLength={200}
              defaultValue={v.motivo}
            />
          </label>
        )}
      </Formulario>
    </Desplegable>
  );
}

/** Saca de Declaración un comprobante que se registró sin haberlo emitido en SUNAT. */
export function DeshacerManual({ venta }: { venta: string }) {
  return (
    <Desplegable
      etiqueta="No se emitió: volver a General"
      etiquetaAbierta="Cerrar"
    >
      <p className="erp-muted text-sm">
        Úsalo solo si registraste el comprobante por error o como prueba. Si
        SUNAT sí lo emitió, se anula con una nota de crédito.
      </p>
      <Formulario
        accion={deshacerManual}
        venta={venta}
        boton="Quitar de Declaración"
        secundario
      >
        {(v) => (
          <>
            <label className="erp-fila-completa">
              Motivo
              <input
                name="motivo"
                required
                minLength={3}
                maxLength={200}
                defaultValue={v.motivo}
              />
            </label>
            <Confirmacion>
              Revisé en SUNAT y este comprobante no existe.
            </Confirmacion>
          </>
        )}
      </Formulario>
    </Desplegable>
  );
}

export function CorregirManual({
  venta,
  factura,
  hoy,
  serie,
  numero,
  fecha,
}: {
  venta: string;
  factura: boolean;
  hoy: string;
  serie: string;
  numero: number;
  fecha: string;
}) {
  return (
    <Desplegable etiqueta="Corregir datos" etiquetaAbierta="Cerrar">
      <Formulario
        accion={corregirManual}
        venta={venta}
        boton="Guardar corrección"
        secundario
      >
        {(v) => (
          <>
            <CamposNumeracion
              factura={factura}
              hoy={hoy}
              valores={{ serie, numero: String(numero), fecha, ...v }}
            />
            <label>
              Motivo
              <input
                name="motivo"
                required
                minLength={3}
                maxLength={200}
                defaultValue={v.motivo}
              />
            </label>
          </>
        )}
      </Formulario>
    </Desplegable>
  );
}

export function NotaManual({
  venta,
  factura,
  hoy,
}: {
  venta: string;
  factura: boolean;
  hoy: string;
}) {
  return (
    <Desplegable etiqueta="Registrar nota de crédito" etiquetaAbierta="Cerrar">
      <p className="erp-muted text-sm">
        Para anular el comprobante completo: emite la nota de crédito en el
        portal de SUNAT y copia aquí sus datos. Después podrás devolver el
        dinero o anular la venta.
      </p>
      <Formulario
        accion={registrarNotaManual}
        venta={venta}
        boton="Registrar nota emitida"
        secundario
      >
        {(v) => (
          <>
            <label>
              Tipo de nota
              <select name="tipo_nota" defaultValue={v.tipo_nota ?? "01"}>
                {Object.entries(tiposNotaCredito).map(([codigo, nombre]) => (
                  <option key={codigo} value={codigo}>
                    {codigo} · {nombre}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Motivo
              <input
                name="motivo"
                required
                minLength={3}
                maxLength={200}
                defaultValue={v.motivo}
              />
            </label>
            <CamposNumeracion factura={factura} hoy={hoy} valores={v} />
            <Confirmacion>
              Ya la emití en SUNAT y estos son sus datos oficiales.
            </Confirmacion>
          </>
        )}
      </Formulario>
    </Desplegable>
  );
}

/** Descarga y carga de la copia oficial (PDF y XML) que entrega SUNAT. */
export function ArchivosManuales({
  venta,
  tipo,
  admin,
  guardados,
}: {
  venta: string;
  tipo: "cpe" | "nota";
  admin: boolean;
  guardados: string[];
}) {
  return (
    <div className="space-y-2">
      {guardados.length > 0 && (
        <div className="erp-barra">
          {guardados.map((formato) => (
            <a
              key={formato}
              className={formato === "pdf" ? "btn" : "btn btn-outline"}
              href={`/sistema/ventas/${venta}/archivo-fiscal/${tipo}/${formato}`}
            >
              {formato.toUpperCase()} oficial de SUNAT
            </a>
          ))}
        </div>
      )}
      {admin && (
        <Desplegable
          etiqueta={
            guardados.length ? "Cambiar archivos" : "Subir PDF y XML de SUNAT"
          }
          etiquetaAbierta="Cerrar"
          primario={!guardados.length}
        >
          <Formulario
            accion={subirArchivoManual}
            venta={venta}
            boton="Guardar archivo"
            secundario
          >
            {() => (
              <label className="erp-fila-completa">
                Archivo PDF o XML (uno a la vez)
                <input type="hidden" name="tipo" value={tipo} />
                <input
                  type="file"
                  name="archivo"
                  required
                  accept=".pdf,.xml,application/pdf,text/xml,application/xml"
                />
              </label>
            )}
          </Formulario>
        </Desplegable>
      )}
    </div>
  );
}
