"use client";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  firmantes,
  lienzoFirma,
  puntoFirma,
  type Firmante,
} from "@/lib/sistema/evidencias";

/** Lienzo de firma (dedo, lápiz o ratón). Guarda el trazo como PNG en el campo firma_<firmante>. */
function LienzoFirma({
  firmante,
  titulo,
  ayuda,
  inicial,
}: {
  firmante: Firmante;
  titulo: string;
  ayuda: string;
  inicial: string;
}) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const activo = useRef<number | null>(null);
  const [valor, setValor] = useState(inicial);
  const [papel, setPapel] = useState(false);

  // Si el formulario volvió con un error, se redibuja la firma que ya estaba.
  useEffect(() => {
    if (!inicial || !lienzo.current) return;
    const imagen = new Image();
    imagen.onload = () =>
      lienzo.current?.getContext("2d")?.drawImage(imagen, 0, 0);
    imagen.src = inicial;
  }, [inicial]);

  function limpiar() {
    const c = lienzo.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    activo.current = null;
    setValor("");
  }
  function dibujar(e: PointerEvent<HTMLCanvasElement>, inicio: boolean) {
    const c = e.currentTarget,
      ctx = c.getContext("2d");
    if (!ctx) return;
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
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
  }
  function terminar(e: PointerEvent<HTMLCanvasElement>) {
    if (activo.current !== e.pointerId) return;
    activo.current = null;
    setValor(e.currentTarget.toDataURL("image/png"));
  }

  return (
    <div className="erp-firma grid gap-2">
      <strong>{titulo}</strong>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={papel}
          onChange={(e) => {
            limpiar();
            setPapel(e.target.checked);
          }}
        />
        Firmará en papel
      </label>
      <div hidden={papel} className="grid gap-2">
        <canvas
          ref={lienzo}
          width={lienzoFirma.ancho}
          height={lienzoFirma.alto}
          aria-label={"Recuadro de firma: " + titulo}
          className="erp-firma-lienzo"
          onPointerDown={(e) => dibujar(e, true)}
          onPointerMove={(e) => dibujar(e, false)}
          onPointerUp={terminar}
          onPointerCancel={terminar}
          onLostPointerCapture={terminar}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-outline"
            onClick={limpiar}
            disabled={!valor}
          >
            Borrar y volver a firmar
          </button>
          <span className="erp-muted text-sm" aria-live="polite">
            {valor ? "Firma lista; se guardará con el acta." : ayuda}
          </span>
        </div>
      </div>
      {papel && (
        <p className="erp-muted text-sm">
          El acta se imprime con la línea para firmar a mano.
        </p>
      )}
      <input
        type="hidden"
        name={`firma_${firmante}`}
        value={papel ? "" : valor}
      />
    </div>
  );
}

/** Firmas del cliente y del personal en pantalla táctil, con la opción de firmar en papel. */
export function FirmasPantalla({
  quien,
  inicial,
}: {
  quien: "entrega" | "recibe";
  inicial: Partial<Record<Firmante, string>>;
}) {
  return (
    <fieldset className="erp-acta-span erp-acta-grupo">
      <legend>Firmas en pantalla</legend>
      <p className="erp-muted erp-acta-span text-sm">
        Firma con el dedo o un lápiz. La firma del cliente queda a nombre de
        quien {quien} el vehículo (datos de arriba); la del taller, a tu nombre.
        Si se firma en papel, deja el recuadro vacío.
      </p>
      {firmantes.map(([firmante]) => (
        <LienzoFirma
          key={firmante}
          firmante={firmante}
          titulo={
            firmante === "cliente"
              ? `Firma de quien ${quien} por el cliente`
              : "Firma del personal del taller"
          }
          ayuda="Firma dentro del recuadro."
          inicial={inicial[firmante] ?? ""}
        />
      ))}
    </fieldset>
  );
}
