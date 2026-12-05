"use client";
import { useActionState } from "react";
import { CapturaFotos } from "./captura-fotos";
import {
  anularFotoVisita,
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
