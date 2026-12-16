"use client";
import { useActionState } from "react";
import { CapturaFotos } from "./captura-fotos";
import { FirmasPantalla } from "./firmas-pantalla";
import {
  anularFirmaActa,
  anularFotoVisita,
  firmarActa,
  prepararFirmaActa,
  registrarFotosVisita,
  type EstadoFotos,
  type EstadoPresentacion,
} from "./evidencias-actions";
import type { MomentoEvidencia } from "@/lib/sistema/evidencias";

const inicial: EstadoFotos = { error: "", ok: false, intento: 0 };

/** Agrega fotos a una visita ya registrada (ingreso pendiente, avance o salida). */
export function AgregarFotos({
  visita,
  vehiculo,
  momento,
  comparar,
}: {
  visita: string;
  vehiculo: string;
  momento: MomentoEvidencia;
  comparar?: { tipo: string; ruta: string }[];
}) {
  const [estado, action, pending] = useActionState(
    registrarFotosVisita,
    inicial,
  );
  return (
    <form
      key={estado.ok ? estado.intento : "pendiente"}
      action={action}
      className="erp-form erp-fields erp-acta"
    >
      <input type="hidden" name="visita" value={visita} />
      <input type="hidden" name="vehiculo" value={vehiculo} />
      <input type="hidden" name="momento" value={momento} />
      <CapturaFotos
        vehiculo={vehiculo}
        obligatorias={false}
        inicial={[]}
        comparar={comparar}
      />
      {estado.error && (
        <p className="erp-notice erp-acta-span" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && (
        <p className="erp-acta-span" role="status">
          Fotos registradas.
        </p>
      )}
      <div className="erp-acta-span">
        <button className="btn" disabled={pending}>
          {pending ? "Registrando…" : "Registrar fotos"}
        </button>
      </div>
    </form>
  );
}

/** Anula una foto equivocada con su motivo (solo administración). */
export function AnularFoto({ foto, visita }: { foto: string; visita: string }) {
  const [estado, action, pending] = useActionState(anularFotoVisita, inicial);
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="foto" value={foto} />
      <input type="hidden" name="visita" value={visita} />
      <label>
        Motivo de la anulación
        <input name="motivo" required minLength={5} maxLength={240} />
      </label>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      <button className="btn" disabled={pending}>
        {pending ? "Anulando…" : "Anular foto"}
      </button>
    </form>
  );
}

const presentacionInicial: EstadoPresentacion = {
  estado: "inicio",
  error: "",
  intento: 0,
};

/**
 * Firma en pantalla un acta ya registrada (PT-20): primero se genera y guarda el PDF exacto
 * que verá el firmante; la firma se registra sobre ese documento. Si la base todavía no
 * admite documentos presentados, se firma como antes.
 */
export function FirmarActa({
  visita,
  tipo,
  firmanteNombre,
}: {
  visita: string;
  tipo: "ingreso" | "salida";
  firmanteNombre: string;
}) {
  const [presentacion, preparar, preparando] = useActionState(
    prepararFirmaActa,
    presentacionInicial,
  );
  if (presentacion.estado === "inicio")
    return (
      <form action={preparar} className="erp-form erp-fields erp-acta">
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="tipo" value={tipo} />
        <p className="erp-muted text-sm erp-acta-span">
          Se genera el documento exacto que verá el firmante. La firma queda
          unida a ese documento y a su huella.
        </p>
        {presentacion.error && (
          <p className="erp-notice erp-acta-span" role="alert">
            {presentacion.error}
          </p>
        )}
        <div className="erp-acta-span">
          <button className="btn" disabled={preparando}>
            {preparando ? "Generando…" : "Preparar documento para firmar"}
          </button>
        </div>
      </form>
    );
  return (
    <FormularioFirmas
      visita={visita}
      tipo={tipo}
      firmanteNombre={firmanteNombre}
      presentacion={
        presentacion.estado === "listo"
          ? { id: presentacion.id, sha256: presentacion.sha256 }
          : null
      }
    />
  );
}

function FormularioFirmas({
  visita,
  tipo,
  firmanteNombre,
  presentacion,
}: {
  visita: string;
  tipo: "ingreso" | "salida";
  firmanteNombre: string;
  presentacion: { id: string; sha256: string } | null;
}) {
  const [estado, action, pending] = useActionState(firmarActa, inicial);
  return (
    <form
      key={estado.intento}
      action={action}
      className="erp-form erp-fields erp-acta"
    >
      <input type="hidden" name="visita" value={visita} />
      <input type="hidden" name="tipo" value={tipo} />
      <input type="hidden" name="firmante_nombre" value={firmanteNombre} />
      {presentacion ? (
        <>
          <input type="hidden" name="presentacion" value={presentacion.id} />
          <p className="erp-acta-span text-sm">
            <a
              className="underline"
              href={"/sistema/documento/presentacion/" + presentacion.id}
              target="_blank"
              rel="noopener"
            >
              Ver el documento que se firma
            </a>{" "}
            · huella SHA-256{" "}
            <code title={presentacion.sha256}>
              {presentacion.sha256.slice(0, 12)}…
            </code>
            . Muéstralo al firmante antes de firmar.
          </p>
        </>
      ) : (
        <p className="erp-muted text-sm erp-acta-span">
          La base todavía no guarda el documento presentado: la firma se
          registra sobre el acta vigente.
        </p>
      )}
      <FirmasPantalla
        quien={tipo === "ingreso" ? "entrega" : "recibe"}
        inicial={{}}
      />
      {estado.error && (
        <p className="erp-notice erp-acta-span" role="alert">
          {estado.error}
        </p>
      )}
      <div className="erp-acta-span">
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar firmas"}
        </button>
      </div>
    </form>
  );
}

/** Anula una firma equivocada con su motivo (solo administración). */
export function AnularFirma({
  firma,
  visita,
}: {
  firma: string;
  visita: string;
}) {
  const [estado, action, pending] = useActionState(anularFirmaActa, inicial);
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="firma" value={firma} />
      <input type="hidden" name="visita" value={visita} />
      <label>
        Motivo de la anulación
        <input name="motivo" required minLength={5} maxLength={240} />
      </label>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      <button className="btn" disabled={pending}>
        {pending ? "Anulando…" : "Anular firma"}
      </button>
    </form>
  );
}
