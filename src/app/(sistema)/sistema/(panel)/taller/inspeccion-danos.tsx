"use client";
import { useState } from "react";
import {
  zonasDano,
  tiposDano,
  maxDanos,
  vistasLaterales,
  perfilVehiculo,
  marcasLaterales,
  type DanoVehiculo,
} from "@/lib/sistema/danos-vehiculo";
export function InspeccionDanos({
  inicial,
  borrador,
}: {
  inicial: DanoVehiculo[];
  borrador?: DanoVehiculo & { indice: number | null };
}) {
  const [danos, setDanos] = useState(inicial);
  const [zona, setZona] = useState<DanoVehiculo["zona"]>(
    borrador?.zona ?? "capo",
  );
  const [tipo, setTipo] = useState<DanoVehiculo["tipo"]>(
    borrador?.tipo ?? "abolladura",
  );
  const [nota, setNota] = useState(borrador?.observacion ?? "");
  const [indice, setIndice] = useState<number | null>(borrador?.indice ?? null);
  const limpiar = () => {
    setNota("");
    setIndice(null);
  };
  return (
    <fieldset className="erp-acta-span erp-acta-grupo">
      <legend>Mapa de daños del vehículo</legend>
      <p className="erp-muted erp-acta-span">
        Selecciona una zona y registra cada daño con su observación.
      </p>
      <div className="erp-acta-span flex flex-wrap gap-6">
        <div className="grid gap-3 justify-items-center w-full sm:w-auto">
          <p className="erp-muted text-xs">Vista superior · frente arriba</p>
          <div
            style={{
              position: "relative",
              width: 220,
              height: 320,
              maxWidth: "100%",
            }}
          >
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
              style={{ width: "100%", height: "100%" }}
            >
              <g stroke="#64748b" strokeWidth=".6" fill="#cbd5e1">
                <rect x="22" y="2" width="56" height="96" rx="17" />
                <rect x="17" y="15" width="6" height="15" rx="2" />
                <rect x="77" y="15" width="6" height="15" rx="2" />
                <rect x="17" y="71" width="6" height="15" rx="2" />
                <rect x="77" y="71" width="6" height="15" rx="2" />
                <path
                  d="M30 34 L36 27 H64 L70 34 Z M30 70 H70 L64 77 H36 Z"
                  fill="#94a3b8"
                />
                <rect
                  x="34"
                  y="37"
                  width="32"
                  height="30"
                  rx="4"
                  fill="#e2e8f0"
                />
              </g>
            </svg>
            {zonasDano.map(([k, v, x, y]) => {
              const n = danos.filter((d) => d.zona === k).length;
              return (
                <button
                  key={k}
                  type="button"
                  title={v}
                  aria-label={v + " — " + n + " daños"}
                  aria-pressed={zona === k}
                  onClick={() => setZona(k)}
                  style={{
                    position: "absolute",
                    left: x + "%",
                    top: y + "%",
                    transform: "translate(-50%,-50%)",
                    width: 30,
                    height: 30,
                    borderRadius: "50%",
                    border:
                      zona === k ? "3px solid #2563eb" : "1px solid #64748b",
                    background: n ? "#b91c1c" : "#f8fafc",
                    color: n ? "white" : "#334155",
                  }}
                >
                  {n || "+"}
                </button>
              );
            })}
          </div>
          <div className="grid gap-3 w-full">
            {vistasLaterales.map((vista) => (
              <div
                key={vista.nombre}
                className="rounded-lg border border-slate-400/30 p-2"
              >
                <p className="text-xs font-semibold">{vista.nombre}</p>
                <div
                  className="relative w-full max-w-[260px]"
                  style={{ height: 112 }}
                >
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    className="w-full h-full"
                  >
                    <polyline
                      points={perfilVehiculo.map((p) => p.join(",")).join(" ")}
                      fill="#cbd5e1"
                      stroke="#64748b"
                      strokeWidth="1"
                    />
                    <path
                      d="M30 43 L40 23 H53 V43 Z M57 23 H64 L75 43 H57 Z"
                      fill="#94a3b8"
                      stroke="#64748b"
                      strokeWidth=".7"
                    />
                    <path
                      d="M55 46 V74 M35 49 H43 M65 49 H73"
                      stroke="#64748b"
                      strokeWidth="1"
                      fill="none"
                    />
                    <g fill="#334155">
                      <ellipse cx="22" cy="76" rx="8" ry="15" />
                      <ellipse cx="80" cy="76" rx="8" ry="15" />
                    </g>
                    <g fill="#cbd5e1">
                      <ellipse cx="22" cy="76" rx="4" ry="7" />
                      <ellipse cx="80" cy="76" rx="4" ry="7" />
                    </g>
                  </svg>
                  {vista.zonas.map((k, i) => {
                    const [x, y] = marcasLaterales[i];
                    const n = danos.filter((d) => d.zona === k).length;
                    return (
                      <button
                        key={k}
                        type="button"
                        aria-label={
                          zonasDano.find((z) => z[0] === k)?.[1] +
                          " — " +
                          n +
                          " daños"
                        }
                        aria-pressed={zona === k}
                        onClick={() => setZona(k)}
                        className="absolute rounded-full font-bold"
                        style={{
                          left: x + "%",
                          top: y + "%",
                          transform: "translate(-50%,-50%)",
                          width: 34,
                          height: 34,
                          border:
                            zona === k
                              ? "3px solid #2563eb"
                              : "1px solid #64748b",
                          background: n ? "#b91c1c" : "#f8fafc",
                          color: n ? "white" : "#334155",
                        }}
                      >
                        {n || "+"}
                      </button>
                    );
                  })}
                </div>
                <p className="erp-muted text-xs">
                  Frente ← · → Parte posterior
                </p>
              </div>
            ))}
          </div>
        </div>
        <div className="flex-1 min-w-60 grid gap-2">
          <label>
            Zona
            <select
              value={zona}
              onChange={(e) => setZona(e.target.value as DanoVehiculo["zona"])}
            >
              {zonasDano.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tipo de daño
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value as DanoVehiculo["tipo"])}
            >
              {tiposDano.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Observación
            <textarea
              maxLength={300}
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Ej.: puerta delantera, cerca de la manija, abolladura de 5 cm con pintura levantada."
            />
          </label>
          <p className="erp-muted text-xs">
            {nota.length}/300 caracteres. Describe la pieza exacta si hay más de
            un daño en el mismo lateral.
          </p>
          <button
            type="button"
            className="btn"
            disabled={
              !nota.trim() || (indice === null && danos.length >= maxDanos)
            }
            onClick={() => {
              const d = { zona, tipo, observacion: nota.trim() };
              setDanos((old) =>
                indice === null
                  ? [...old, d]
                  : old.map((x, i) => (i === indice ? d : x)),
              );
              limpiar();
            }}
          >
            {indice === null ? "Añadir daño" : "Guardar cambios"}
          </button>
          {(nota.trim() || indice !== null) && (
            <button type="button" onClick={limpiar}>
              Cancelar borrador
            </button>
          )}
        </div>
      </div>
      <input type="hidden" name="danos" value={JSON.stringify(danos)} />
      <input
        type="hidden"
        name="dano_pendiente"
        value={nota.trim() || indice !== null ? "si" : "no"}
      />
      <input
        type="hidden"
        name="dano_borrador"
        value={JSON.stringify({ zona, tipo, observacion: nota, indice })}
      />
      <p className="erp-acta-span" aria-live="polite">
        {danos.length} de {maxDanos} daños registrados.
      </p>
      {danos.map((d, i) => (
        <div key={i} className="erp-acta-span erp-panel">
          <strong>
            {i + 1}. {zonasDano.find(([k]) => k === d.zona)?.[1]} ·{" "}
            {tiposDano.find(([k]) => k === d.tipo)?.[1]}
          </strong>
          <p>{d.observacion}</p>
          <button
            type="button"
            onClick={() => {
              setZona(d.zona);
              setTipo(d.tipo);
              setNota(d.observacion);
              setIndice(i);
            }}
          >
            Editar
          </button>
          {" · "}
          <button
            type="button"
            onClick={() => {
              setDanos((old) => old.filter((_, j) => j !== i));
              limpiar();
            }}
          >
            Quitar del borrador
          </button>
        </div>
      ))}
    </fieldset>
  );
}
