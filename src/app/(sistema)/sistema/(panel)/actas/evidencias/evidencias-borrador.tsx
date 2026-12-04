/* eslint-disable @next/next/no-img-element -- previsualizaciones locales de Blob, sin servidor */
"use client";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  fotosFaltantes,
  momentosEvidencia,
  puntoFirma,
  validarFotoLocal,
  vistasEvidencia,
  type MomentoEvidencia,
  type VistaEvidencia,
} from "@/lib/sistema/evidencia-borrador";
type Foto = { url: string; nombre: string };
type Fotos = Partial<
  Record<MomentoEvidencia, Partial<Record<VistaEvidencia, Foto>>>
>;
function Firma({ titulo }: { titulo: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const activo = useRef<number | null>(null);
  const [trazo, setTrazo] = useState(false);
  const [papel, setPapel] = useState(false);
  function limpiar() {
    const c = canvas.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    activo.current = null;
    setTrazo(false);
  }
  function dibujar(e: PointerEvent<HTMLCanvasElement>, inicio: boolean) {
    const c = e.currentTarget,
      ctx = c.getContext("2d");
    if (!ctx || papel) return;
    const p = puntoFirma(
      e.clientX,
      e.clientY,
      c.getBoundingClientRect(),
      c.width,
      c.height,
    );
    if (!p) return;
    if (inicio) {
      if (activo.current !== null) return;
      activo.current = e.pointerId;
      c.setPointerCapture(e.pointerId);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + 0.1, p.y + 0.1);
    } else {
      if (activo.current !== e.pointerId) return;
      ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = "#172133";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
    setTrazo(true);
  }
  function terminar(e: PointerEvent<HTMLCanvasElement>) {
    if (activo.current === e.pointerId) activo.current = null;
  }
  return (
    <section className="erp-panel grid gap-2">
      <h3>{titulo}</h3>
      <label className="flex gap-2 items-center">
        <input
          type="checkbox"
          checked={papel}
          onChange={(e) => {
            limpiar();
            setPapel(e.target.checked);
          }}
        />{" "}
        Firmar en papel
      </label>
      <div hidden={papel}>
        <canvas
          ref={canvas}
          width={600}
          height={200}
          aria-label={"Área de práctica: " + titulo}
          className="w-full rounded border border-slate-400 bg-white"
          style={{ touchAction: "none" }}
          onPointerDown={(e) => dibujar(e, true)}
          onPointerMove={(e) => dibujar(e, false)}
          onPointerUp={terminar}
          onPointerCancel={terminar}
          onLostPointerCapture={terminar}
        />
        <button
          type="button"
          className="btn btn-outline"
          onClick={limpiar}
          disabled={!trazo}
        >
          Limpiar firma
        </button>
        <p className="erp-muted text-sm" aria-live="polite">
          {trazo
            ? "Trazo local de prueba; no firmado ni guardado."
            : "Dibuja con el dedo, lápiz o ratón."}
        </p>
      </div>
      {papel && <p>La firma se realizará en el documento impreso.</p>}
    </section>
  );
}
export function EvidenciasBorrador() {
  const [momento, setMomento] = useState<MomentoEvidencia>("ingreso");
  const [fotos, setFotos] = useState<Fotos>({});
  const [error, setError] = useState("");
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const lista = urls.current;
    return () => {
      for (const url of lista) URL.revokeObjectURL(url);
      lista.clear();
    };
  }, []);
  function quitar(m: MomentoEvidencia, k: VistaEvidencia) {
    const anterior = fotos[m]?.[k];
    if (anterior) {
      URL.revokeObjectURL(anterior.url);
      urls.current.delete(anterior.url);
    }
    setFotos((old) => {
      const copia = { ...old[m] };
      delete copia[k];
      return { ...old, [m]: copia };
    });
  }
  function agregar(k: VistaEvidencia, file: File | undefined) {
    if (!file) return;
    const mensaje = validarFotoLocal(file.type, file.size);
    if (mensaje) {
      setError(mensaje);
      return;
    }
    const url = URL.createObjectURL(file);
    urls.current.add(url);
    const anterior = fotos[momento]?.[k];
    if (anterior) {
      URL.revokeObjectURL(anterior.url);
      urls.current.delete(anterior.url);
    }
    setFotos((old) => ({
      ...old,
      [momento]: { ...old[momento], [k]: { url, nombre: file.name } },
    }));
    setError("");
  }
  const faltan = fotosFaltantes(
    vistasEvidencia.filter(([k]) => !!fotos[momento]?.[k]).map(([k]) => k),
  );
  return (
    <div className="grid gap-4">
      <section className="erp-panel erp-card grid gap-3">
        <h2>Captura de fotografías</h2>
        <div className="flex flex-wrap gap-2">
          {momentosEvidencia.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={m === momento}
              className={m === momento ? "btn" : "btn btn-outline"}
              onClick={() => {
                setMomento(m);
                setError("");
              }}
            >
              {m === "ingreso" ? "Ingreso" : "Salida"}
            </button>
          ))}
        </div>
        <p className="erp-muted" aria-live="polite">
          {5 - faltan.length}/5 vistas principales seleccionadas; detalle de
          daño opcional.
        </p>
        {error && (
          <p role="alert" className="erp-notice">
            {error}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {vistasEvidencia.map(([k, etiqueta]) => {
            const foto = fotos[momento]?.[k];
            return (
              <div
                className="erp-panel rounded-lg border border-slate-400/30 p-3 grid gap-2"
                key={k}
              >
                <h3>{etiqueta}</h3>
                {foto ? (
                  <>
                    <img
                      src={foto.url}
                      alt={"Prueba: " + etiqueta}
                      className="w-full aspect-video object-contain bg-slate-400/10 rounded"
                    />
                    <p className="text-xs break-all">{foto.nombre}</p>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => quitar(momento, k)}
                    >
                      Quitar
                    </button>
                  </>
                ) : (
                  <p className="erp-muted">Sin fotografía seleccionada</p>
                )}
                <label className="text-sm">
                  Elegir o tomar foto
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    className="block w-full text-sm"
                    onChange={(e) => {
                      agregar(k, e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            );
          })}
        </div>
        <p className="erp-muted text-sm">
          JPG, PNG o WebP, máximo 8 MB. La validación de contenido y reducción a
          1600 px se realizará en el servidor cuando se implemente Storage.
        </p>
      </section>
      <section className="erp-panel erp-card grid gap-3">
        <h2>Comparación de ingreso y salida</h2>
        {vistasEvidencia.map(([k, label]) => (
          <div key={k} className="grid gap-2">
            <h3>{label}</h3>
            <div className="grid grid-cols-2 gap-3">
              {momentosEvidencia.map((m) => (
                <div key={m} className="border border-slate-400/30 rounded p-2">
                  <p className="text-sm">
                    {m === "ingreso" ? "Ingreso" : "Salida"}
                  </p>
                  {fotos[m]?.[k] ? (
                    <img
                      src={fotos[m]![k]!.url}
                      alt={label + " al " + m}
                      className="w-full aspect-video object-contain"
                    />
                  ) : (
                    <p className="erp-muted text-sm">Sin evidencia local</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>
      <section className="erp-panel erp-card grid gap-3">
        <h2>Firmas de práctica</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <Firma titulo="Cliente" />
          <Firma titulo="Personal del taller" />
        </div>
        <p className="erp-muted text-sm">
          Los trazos no tienen validez como acta registrada. La persistencia
          privada y el PDF firmado requieren la integración posterior.
        </p>
      </section>
    </div>
  );
}
