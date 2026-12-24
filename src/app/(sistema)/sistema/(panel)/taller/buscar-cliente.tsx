"use client";

import { useRef, useState, useTransition } from "react";
import type { ResultadoClientes } from "@/lib/sistema/buscar-cliente";
import { buscarPropietarios } from "./actions";

export type ClienteInicial = { id: string; nombre: string };

/**
 * Busca un cliente en todo el directorio y deja su id en el formulario que lo contiene
 * (PT-39.2). El valor va en un campo oculto para que no se pierda si la acción devuelve error.
 */
export function BuscarCliente({
  name,
  etiqueta,
  inicial = null,
  excluir,
  inactivos = false,
  requerido = false,
  alElegir,
}: {
  name: string;
  etiqueta: string;
  inicial?: ClienteInicial | null;
  excluir?: string;
  inactivos?: boolean;
  requerido?: boolean;
  alElegir?: (cliente: ClienteInicial | null) => void;
}) {
  const [elegido, cambiarElegido] = useState(inicial);
  const [texto, cambiarTexto] = useState("");
  const [resultado, cambiarResultado] = useState<ResultadoClientes>();
  const [buscando, iniciar] = useTransition();
  const campo = useRef<HTMLInputElement>(null);
  const cambiar = useRef<HTMLButtonElement>(null);

  function elegir(cliente: ClienteInicial | null) {
    cambiarElegido(cliente);
    cambiarResultado(undefined);
    cambiarTexto("");
    alElegir?.(cliente);
    // El botón pulsado desaparece: el foco pasa al control que lo reemplaza.
    requestAnimationFrame(() =>
      (cliente ? cambiar.current : campo.current)?.focus(),
    );
  }

  function buscar() {
    iniciar(async () => {
      try {
        cambiarResultado(await buscarPropietarios(texto, inactivos));
      } catch {
        cambiarResultado({ estado: "error" });
      }
    });
  }

  const clientes =
    resultado?.estado === "listo"
      ? resultado.clientes.filter((c) => c.id !== excluir)
      : [];
  return (
    <div>
      <input type="hidden" name={name} value={elegido?.id ?? ""} />
      {elegido ? (
        <>
          <p>
            {etiqueta}: <strong>{elegido.nombre}</strong>
          </p>
          <button
            ref={cambiar}
            type="button"
            className="btn btn-outline"
            onClick={() => elegir(null)}
          >
            Quitar y buscar otro
          </button>
        </>
      ) : (
        <>
          <label>
            {etiqueta}
            <input
              ref={campo}
              type="search"
              maxLength={80}
              required={requerido}
              autoComplete="off"
              placeholder="Nombre, DNI, RUC, teléfono o placa"
              value={texto}
              onChange={(e) => {
                cambiarTexto(e.target.value);
                cambiarResultado(undefined);
              }}
              onKeyDown={(e) => {
                // Enter busca; no envía el formulario a medio llenar.
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (!buscando) buscar();
              }}
            />
          </label>
          <button
            type="button"
            className="btn btn-outline mt-2"
            disabled={buscando}
            onClick={buscar}
          >
            {buscando ? "Buscando…" : "Buscar cliente"}
          </button>
          <div role="status" className="mt-2">
            {resultado?.estado === "corto" &&
              "Escribe al menos 2 letras o números."}
            {resultado?.estado === "error" &&
              "No se pudo consultar el directorio. Vuelve a intentar."}
            {resultado?.estado === "listo" &&
              (clientes.length === 0
                ? inactivos
                  ? "No hay clientes con esos datos."
                  : "No hay clientes activos con esos datos."
                : resultado.total > resultado.clientes.length
                  ? `Hay ${resultado.total} coincidencias y se muestran ${resultado.clientes.length}. Escribe más datos si no aparece.`
                  : "Elige al cliente.")}
          </div>
          {clientes.length > 0 && (
            <ul className="mt-2 space-y-2">
              {clientes.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="underline text-left"
                    onClick={() => elegir({ id: c.id, nombre: c.nombre })}
                  >
                    {[c.nombre, c.documento, c.telefono]
                      .filter(Boolean)
                      .join(" · ")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
