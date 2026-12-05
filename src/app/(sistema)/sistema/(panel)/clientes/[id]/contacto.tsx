"use client";

import { useActionState } from "react";
import { etiquetasSugeridas } from "@/lib/sistema/clientes-contacto";
import { actualizarContacto, type EstadoContacto } from "./contacto-actions";

const inicial: EstadoContacto = { error: "", ok: "", valores: null };

export type ContactoCliente = {
  id: string;
  whatsapp: string | null;
  correo: string | null;
  direccion: string | null;
  notas_internas: string | null;
  etiquetas: string[];
};

/** Datos de contacto y etiquetas del cliente; conserva lo escrito si hay error. */
export function FormularioContacto({
  cliente,
  enUso,
}: {
  cliente: ContactoCliente;
  enUso: string[];
}) {
  const [estado, action, pending] = useActionState(actualizarContacto, inicial);
  const v = estado.valores;
  const valor = (nombre: keyof ContactoCliente, otro: string | null) =>
    v?.[nombre] ?? otro ?? "";
  const sugerencias = [...new Set([...etiquetasSugeridas, ...enUso])];
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={cliente.id} />
      <label>
        WhatsApp
        <input
          name="whatsapp"
          type="tel"
          inputMode="tel"
          maxLength={20}
          placeholder="51 987 654 321"
          defaultValue={valor("whatsapp", cliente.whatsapp)}
        />
      </label>
      <label>
        Correo
        <input
          name="correo"
          type="email"
          maxLength={120}
          defaultValue={valor("correo", cliente.correo)}
        />
      </label>
      <label>
        Dirección
        <input
          name="direccion"
          maxLength={200}
          defaultValue={valor("direccion", cliente.direccion)}
        />
      </label>
      <label>
        Etiquetas (separadas por comas)
        <input
          name="etiquetas"
          maxLength={330}
          list="etiquetas-cliente"
          placeholder="frecuente, flota"
          defaultValue={v?.etiquetas ?? cliente.etiquetas.join(", ")}
        />
        <datalist id="etiquetas-cliente">
          {sugerencias.map((e) => (
            <option key={e} value={e} />
          ))}
        </datalist>
        <span className="erp-muted text-sm">
          Sugeridas: {sugerencias.join(", ")}. Puedes crear otras.
        </span>
      </label>
      <label>
        Notas internas (no se imprimen)
        <textarea
          name="notas_internas"
          maxLength={1000}
          defaultValue={valor("notas_internas", cliente.notas_internas)}
        />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar contacto"}
        </button>
      </div>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </form>
  );
}
