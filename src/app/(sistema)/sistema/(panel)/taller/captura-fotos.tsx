/* eslint-disable @next/next/no-img-element -- imágenes privadas servidas por /sistema/documento/evidencia */
"use client";
import { useState } from "react";
import {
  etiquetaVista,
  fotosFaltantes,
  maxDetallesDano,
  maxLadoFoto,
  urlEvidencia,
  validarFotoLocal,
  vistasPrincipales,
  type FotoFormulario,
  type VistaEvidencia,
} from "@/lib/sistema/evidencias";
import { subirFotoEvidencia } from "./evidencias-actions";

/**
 * Reduce la foto en el navegador antes de enviarla, para no superar el límite de subida.
 * Si el navegador no puede, se envía el original; el servidor siempre vuelve a validarla.
 */
export async function reducirFoto(archivo: File): Promise<File> {
  try {
    const imagen = await createImageBitmap(archivo, {
      imageOrientation: "from-image",
    });
    const escala = Math.min(
      1,
      maxLadoFoto / Math.max(imagen.width, imagen.height),
    );
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.round(imagen.width * escala);
    lienzo.height = Math.round(imagen.height * escala);
    lienzo
      .getContext("2d")
      ?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    imagen.close();
    const blob = await new Promise<Blob | null>((listo) =>
      lienzo.toBlob(listo, "image/jpeg", 0.85),
    );
    return blob
      ? new File([blob], "foto.jpg", { type: "image/jpeg" })
      : archivo;
  } catch {
    return archivo;
  }
}

export function MiniaturaEvidencia({
  ruta,
  alt,
}: {
  ruta?: string;
  alt: string;
}) {
  return ruta ? (
    <a href={urlEvidencia(ruta)} target="_blank" rel="noopener">
      <img
        src={urlEvidencia(ruta)}
        alt={alt}
        className="erp-evidencia-foto"
        loading="lazy"
      />
    </a>
  ) : (
    <p className="erp-evidencia-vacia erp-muted text-sm">Sin foto</p>
  );
}

/**
 * Fotos de evidencia: las cuatro caras y el tablero (obligatorias al ingreso) y detalles de
 * daño opcionales. Cada foto se sube al tomarla; el formulario envía sus rutas en «fotos».
 * Con «comparar», muestra al lado la foto del ingreso de la misma vista.
 */
export function CapturaFotos({
  vehiculo,
  obligatorias,
  inicial,
  comparar,
  titulo = "Fotos del vehículo",
}: {
  vehiculo: string;
  obligatorias: boolean;
  inicial: FotoFormulario[];
  comparar?: { tipo: string; ruta: string }[];
  titulo?: string;
}) {
  const [fotos, setFotos] = useState(inicial);
  const [subiendo, setSubiendo] = useState<VistaEvidencia | null>(null);
  const [error, setError] = useState("");
  const faltan = fotosFaltantes(fotos);
  const detalles = fotos.filter((f) => f.tipo === "dano");

  async function subir(tipo: VistaEvidencia, archivo: File | undefined) {
    if (!archivo) return;
    const aviso = validarFotoLocal(archivo.type, archivo.size);
    if (aviso) {
      setError(`${etiquetaVista[tipo]}: ${aviso}`);
      return;
    }
    setError("");
    setSubiendo(tipo);
    const datos = new FormData();
    datos.set("vehiculo", vehiculo);
    datos.set("foto", await reducirFoto(archivo));
    const r = await subirFotoEvidencia(datos).catch(() => ({
      error: "No se pudo subir la foto. Revisa la conexión.",
    }));
    setSubiendo(null);
    if ("ruta" in r && r.ruta) {
      const ruta = r.ruta;
      setFotos((old) => [
        ...(tipo === "dano" ? old : old.filter((f) => f.tipo !== tipo)),
        { tipo, ruta },
      ]);
    } else setError(`${etiquetaVista[tipo]}: ${r.error}`);
  }

  const selector = (tipo: VistaEvidencia, texto: string) => (
    <label className="btn btn-outline erp-evidencia-boton">
      {subiendo === tipo ? "Subiendo…" : texto}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        disabled={subiendo !== null}
        className="sr-only"
        onChange={(e) => {
          void subir(tipo, e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </label>
  );

  return (
    <fieldset className="erp-acta-span erp-acta-grupo erp-evidencias-grupo">
      <legend>{titulo}</legend>
      <p className="erp-muted erp-acta-span text-sm">
        {obligatorias
          ? "Toma las cuatro caras y el tablero (obligatorias). "
          : "Fotos opcionales. "}
        JPG, PNG o WebP de hasta 8 MB; se guardan reducidas y privadas.
      </p>
      <p className="erp-acta-span text-sm" aria-live="polite">
        {5 - faltan.length} de 5 vistas principales
        {detalles.length ? ` · ${detalles.length} detalles de daño` : ""}
        {obligatorias && faltan.length
          ? ` · Faltan: ${faltan.map((k) => etiquetaVista[k].toLowerCase()).join(", ")}`
          : ""}
      </p>
      {error && (
        <p className="erp-notice erp-acta-span" role="alert">
          {error}
        </p>
      )}
      <div className="erp-acta-span erp-evidencias">
        {vistasPrincipales.map((tipo) => {
          const foto = fotos.find((f) => f.tipo === tipo);
          const previa = comparar?.find((f) => f.tipo === tipo);
          return (
            <div key={tipo} className="erp-evidencia">
              <strong className="text-sm">
                {etiquetaVista[tipo]}
                {obligatorias && " *"}
              </strong>
              {comparar ? (
                <div className="erp-evidencia-par">
                  <figure>
                    <MiniaturaEvidencia
                      ruta={previa?.ruta}
                      alt={`${etiquetaVista[tipo]} al ingreso`}
                    />
                    <figcaption>Ingreso</figcaption>
                  </figure>
                  <figure>
                    <MiniaturaEvidencia
                      ruta={foto?.ruta}
                      alt={`${etiquetaVista[tipo]} a la salida`}
                    />
                    <figcaption>Salida</figcaption>
                  </figure>
                </div>
              ) : (
                <MiniaturaEvidencia
                  ruta={foto?.ruta}
                  alt={etiquetaVista[tipo]}
                />
              )}
              <div className="erp-evidencia-acciones">
                {selector(tipo, foto ? "Cambiar foto" : "Tomar foto")}
                {foto && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={subiendo !== null}
                    onClick={() =>
                      setFotos((old) => old.filter((f) => f !== foto))
                    }
                  >
                    Quitar
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {detalles.map((foto, i) => (
          <div key={foto.ruta} className="erp-evidencia">
            <strong className="text-sm">Detalle de daño {i + 1}</strong>
            <MiniaturaEvidencia
              ruta={foto.ruta}
              alt={`Detalle de daño ${i + 1}`}
            />
            <div className="erp-evidencia-acciones">
              <button
                type="button"
                className="btn btn-outline"
                disabled={subiendo !== null}
                onClick={() => setFotos((old) => old.filter((f) => f !== foto))}
              >
                Quitar
              </button>
            </div>
          </div>
        ))}
      </div>
      {detalles.length < maxDetallesDano && (
        <div className="erp-acta-span">
          {selector("dano", "Agregar foto de detalle de daño")}
        </div>
      )}
      <input type="hidden" name="fotos" value={JSON.stringify(fotos)} />
      <input
        type="hidden"
        name="foto_pendiente"
        value={subiendo ? "si" : "no"}
      />
    </fieldset>
  );
}
