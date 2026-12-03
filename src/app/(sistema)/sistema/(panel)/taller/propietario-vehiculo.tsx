"use client";

import { useState, useTransition } from "react";
import { buscarPropietariosPorDocumento } from "./actions";

type Propietario = { id: string; nombre: string };

export function PropietarioVehiculo({
  propietarios,
  inicial,
}: {
  propietarios: Propietario[];
  inicial: string;
}) {
  const [propietario, elegirPropietario] = useState(inicial);
  const [documento, cambiarDocumento] = useState("");
  const [consulta, cambiarConsulta] =
    useState<Awaited<ReturnType<typeof buscarPropietariosPorDocumento>>>();
  const [consultando, iniciarConsulta] = useTransition();
  const resultados =
    consulta?.estado === "consultado" ? consulta.propietarios : [];
  const encontrados = resultados.filter((item) => item.activo);
  const opciones = propietarios.concat(
    encontrados.filter(
      (item) => !propietarios.some((actual) => actual.id === item.id),
    ),
  );

  function consultar() {
    iniciarConsulta(async () => {
      try {
        cambiarConsulta(await buscarPropietariosPorDocumento(documento));
      } catch {
        cambiarConsulta({ estado: "error" });
      }
    });
  }

  return (
    <>
      <label>
        Propietario existente
        <select
          name="cliente_id"
          value={propietario}
          onChange={(event) => elegirPropietario(event.target.value)}
        >
          <option value="">
            Buscar por documento o registrar un propietario
          </option>
          {opciones.map((item) => (
            <option key={item.id} value={item.id}>
              {item.nombre}
            </option>
          ))}
        </select>
      </label>
      {!propietario && (
        <>
          <label>
            DNI o RUC
            <input
              name="documento"
              maxLength={25}
              value={documento}
              readOnly={consultando}
              onChange={(event) => {
                cambiarDocumento(event.target.value);
                cambiarConsulta(undefined);
              }}
            />
          </label>
          <div>
            <button
              type="button"
              className="btn btn-outline"
              disabled={consultando || !documento.trim()}
              onClick={consultar}
            >
              {consultando ? "Buscando…" : "Buscar propietario por documento"}
            </button>
            <div role="status" className="mt-2">
              {consulta?.estado === "invalido" &&
                "Ingresa un DNI de 8 dígitos o un RUC de 11 dígitos."}
              {consulta?.estado === "error" &&
                "No se pudo consultar el directorio."}
              {consulta?.estado === "consultado" &&
                resultados.length === 0 &&
                "No hay coincidencias en el directorio."}
              {resultados.length > 0 &&
                encontrados.length === 0 &&
                "El documento corresponde a un propietario inactivo."}
            </div>
            {encontrados.length > 0 && (
              <ul className="mt-2 space-y-2">
                {encontrados.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="underline"
                      onClick={() => elegirPropietario(item.id)}
                    >
                      Usar ficha de {item.nombre} · {item.documento}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <label>
            Nombre del propietario nuevo
            <input name="nombre" maxLength={120} />
          </label>
          <label>
            Teléfono
            <input name="telefono" type="tel" maxLength={25} />
          </label>
        </>
      )}
    </>
  );
}
