"use client";
import { useActionState } from "react";
import { CapturaFotos } from "./captura-fotos";
import { FirmasPantalla } from "./firmas-pantalla";
import {
  anularFirmaActa,
  anularFotoVisita,
  firmarActa,
  registrarFotosVisita,
  type EstadoFotos,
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

/** Firma en pantalla un acta ya registrada; solo se guardan los recuadros firmados. */
export function FirmarActa({
  visita,
  tipo,
  firmanteNombre,
}: {
  visita: string;
  tipo: "ingreso" | "salida";
  firmanteNombre: string;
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
