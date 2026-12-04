"use client";

import { useActionState, useState } from "react";
import { sol } from "@/lib/sistema/taller";
import { mediosCobro } from "@/lib/sistema/ventas";
import { registrarDevolucion } from "./actions";

export type CobroParaDevolver = {
  id: string;
  medio: keyof typeof mediosCobro;
  importe: number;
  referencia: string | null;
};

export function FormularioDevolucion({
  venta,
  cobros,
  importe,
  saldo,
}: {
  venta: string;
  cobros: CobroParaDevolver[];
  importe: number;
  saldo: number;
}) {
  const [estado, registrar, pendiente] = useActionState(registrarDevolucion, {
    error: "",
  });
  const [referencias, setReferencias] = useState<Record<string, string>>({});
  const [motivo, setMotivo] = useState("");
  const [confirmado, setConfirmado] = useState(false);
  const hayOtrosMedios = cobros.some((cobro) => cobro.medio !== "efectivo");
  const hayEfectivo = cobros.some((cobro) => cobro.medio === "efectivo");

  return (
    <form action={registrar} className="erp-form">
      <input type="hidden" name="venta" value={venta} />
      <p>
        Importe a reembolsar <strong>{sol.format(importe)}</strong>. Se
        devolverán todos los repuestos al almacén de origen.
      </p>
      {saldo > 0 && (
        <p>El saldo pendiente de {sol.format(saldo)} quedará cancelado.</p>
      )}
      {hayEfectivo && (
        <p className="erp-muted">
          La parte en efectivo se descontará de tu turno abierto.
        </p>
      )}
      {hayOtrosMedios && (
        <p className="erp-muted">
          Completa los reembolsos con el proveedor de cada medio de pago e
          indica sus referencias.
        </p>
      )}
      <fieldset className="space-y-3">
        <legend>Detalle de reembolsos</legend>
        {cobros.map((cobro) => (
          <div key={cobro.id}>
            <p>
              {mediosCobro[cobro.medio]} ·{" "}
              <strong>{sol.format(cobro.importe)}</strong>
              {cobro.referencia ? ` · Cobro ${cobro.referencia}` : ""}
            </p>
            {cobro.medio === "efectivo" ? (
              <input name={`cobro_${cobro.id}`} type="hidden" value="" />
            ) : (
              <label>
                Referencia del reembolso
                <input
                  name={`cobro_${cobro.id}`}
                  required
                  maxLength={100}
                  value={referencias[cobro.id] ?? ""}
                  onChange={(evento) => {
                    const valor = evento.target.value;
                    setReferencias((actuales) => ({
                      ...actuales,
                      [cobro.id]: valor,
                    }));
                  }}
                />
              </label>
            )}
          </div>
        ))}
      </fieldset>
      <label>
        Motivo de la devolución
        <textarea
          name="motivo"
          value={motivo}
          onChange={(evento) => setMotivo(evento.target.value)}
          required
          minLength={3}
          maxLength={240}
        />
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          name="confirmado"
          value="si"
          required
          checked={confirmado}
          onChange={(evento) => setConfirmado(evento.target.checked)}
        />
        {hayOtrosMedios
          ? "Confirmo la devolución total y los reembolsos externos indicados."
          : "Confirmo la devolución total de la venta."}
      </label>
      <button className="btn" disabled={pendiente}>
        {pendiente ? "Registrando…" : "Registrar devolución total"}
      </button>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
    </form>
  );
}
