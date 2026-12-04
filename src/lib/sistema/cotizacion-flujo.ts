import {
  estimarCotizacion,
  type LineaBorrador,
} from "./cotizaciones-borrador.ts";

export type BorradorComercial = {
  origen: "taller" | "mostrador";
  cliente: string;
  placa: string;
  vigencia: string;
  condiciones: string;
  garantia: string;
  tasa: string;
  lineas: LineaBorrador[];
};
export type EstadoComercial =
  | "borrador"
  | "enviada"
  | "aprobada"
  | "rechazada"
  | "vencida"
  | "convertida"
  | "sustituida";
export const mediosAprobacion = [
  "firma",
  "WhatsApp",
  "correo",
  "llamada",
] as const;
export type VersionComercial = {
  numero: number;
  estado: EstadoComercial;
  datos: BorradorComercial;
  creada: number;
  vence: number;
  enviada?: number;
  respuesta?: number;
  aprobacion?: { nombre: string; medio: (typeof mediosAprobacion)[number] };
  motivo?: string;
  conversion?: {
    destino: "orden de trabajo" | "venta de mostrador";
    total: number;
  };
};
export type AccionComercial =
  | { tipo: "enviar" }
  | { tipo: "vencer" }
  | { tipo: "aprobar"; nombre: string; medio: string }
  | { tipo: "rechazar"; motivo: string }
  | { tipo: "convertir" }
  | { tipo: "renovar"; datos: BorradorComercial }
  | { tipo: "guardar"; datos: BorradorComercial };
export type ResultadoFlujo =
  { ok: true; versiones: VersionComercial[] } | { ok: false; error: string };
export function validarBorrador(d: BorradorComercial) {
  const dias = Number(d.vigencia);
  return (
    !!d.cliente.trim() &&
    d.cliente.length <= 120 &&
    (d.origen === "mostrador" || !!d.placa.trim()) &&
    d.placa.length <= 12 &&
    /^\d{1,3}$/.test(d.vigencia) &&
    dias >= 1 &&
    dias <= 365 &&
    d.condiciones.length <= 1000 &&
    d.garantia.length <= 500 &&
    d.lineas.every(
      (l) => l.descripcion.length <= 240 && l.unidad.length <= 12,
    ) &&
    !!estimarCotizacion(d.lineas, d.tasa)
  );
}
export function crearVersion(
  d: BorradorComercial,
  numero: number,
  ahora: number,
): VersionComercial {
  if (!validarBorrador(d) || !Number.isFinite(ahora))
    throw new Error("Completa los datos y las líneas de la cotización.");
  return {
    numero,
    estado: "borrador",
    datos: structuredClone(d),
    creada: ahora,
    vence: ahora + Number(d.vigencia) * 86400000,
  };
}
export function estadoEn(v: VersionComercial, ahora: number): EstadoComercial {
  return v.estado === "enviada" && ahora >= v.vence ? "vencida" : v.estado;
}
export function transicion(
  versiones: VersionComercial[],
  accion: AccionComercial,
  ahora: number,
): ResultadoFlujo {
  const fail = (error: string): ResultadoFlujo => ({ ok: false, error });
  const v = versiones.at(-1);
  if (!v || !Number.isFinite(ahora) || ahora < v.creada)
    return fail("No hay una versión válida.");
  const estado = estadoEn(v, ahora);
  const reemplazar = (c: Partial<VersionComercial>): ResultadoFlujo => ({
    ok: true,
    versiones: [...versiones.slice(0, -1), { ...v, ...c }],
  });
  switch (accion.tipo) {
    case "guardar":
      if (estado !== "borrador") return fail("Solo se edita un borrador.");
      if (!validarBorrador(accion.datos))
        return fail("Completa los datos y líneas.");
      return reemplazar({
        datos: structuredClone(accion.datos),
        vence: v.creada + Number(accion.datos.vigencia) * 86400000,
      });
    case "enviar":
      return estado === "borrador" && ahora < v.vence
        ? reemplazar({ estado: "enviada", enviada: ahora })
        : fail("El borrador debe estar vigente.");
    case "vencer":
      return estado === "vencida"
        ? reemplazar({ estado: "vencida" })
        : fail("La cotización enviada todavía no vence.");
    case "aprobar": {
      const medio = mediosAprobacion.find((x) => x === accion.medio),
        nombre = accion.nombre.trim();
      if (
        estado !== "enviada" ||
        !medio ||
        nombre.length < 2 ||
        nombre.length > 120
      )
        return fail(
          "Requiere una cotización enviada vigente, nombre y medio de aprobación.",
        );
      return reemplazar({
        estado: "aprobada",
        respuesta: ahora,
        aprobacion: { nombre, medio },
      });
    }
    case "rechazar": {
      const motivo = accion.motivo.trim();
      return estado === "enviada" && motivo.length >= 3 && motivo.length <= 240
        ? reemplazar({ estado: "rechazada", respuesta: ahora, motivo })
        : fail(
            "Requiere una cotización enviada vigente y un motivo de 3 a 240 caracteres.",
          );
    }
    case "renovar": {
      if (estado !== "enviada" && estado !== "vencida")
        return fail("Solo se versiona una cotización enviada o vencida.");
      if (!validarBorrador(accion.datos))
        return fail("Completa los datos de la nueva versión.");
      return {
        ok: true,
        versiones: [
          ...versiones.slice(0, -1),
          { ...v, estado: estado === "vencida" ? "vencida" : "sustituida" },
          crearVersion(accion.datos, v.numero + 1, ahora),
        ],
      };
    }
    case "convertir": {
      if (estado !== "aprobada")
        return fail("Solo una cotización aprobada puede convertirse.");
      const t = estimarCotizacion(v.datos.lineas, v.datos.tasa);
      if (!t) return fail("Importes inválidos.");
      return reemplazar({
        estado: "convertida",
        conversion: {
          destino:
            v.datos.origen === "taller"
              ? "orden de trabajo"
              : "venta de mostrador",
          total: t.total,
        },
      });
    }
  }
}
export function resumenComercial(versiones: VersionComercial[], ahora: number) {
  const enviadas = versiones.filter((v) => v.enviada !== undefined),
    aprobadas = enviadas.filter((v) => v.aprobacion !== undefined);
  const respuestas = enviadas.filter((v) => v.respuesta !== undefined);
  return {
    enviadas: enviadas.length,
    aprobadas: aprobadas.length,
    tasa: enviadas.length ? (aprobadas.length / enviadas.length) * 100 : null,
    promedioHoras: respuestas.length
      ? respuestas.reduce(
          (a, v) => a + (v.respuesta! - v.enviada!) / 3600000,
          0,
        ) / respuestas.length
      : null,
    porVencer: enviadas.filter(
      (v) => estadoEn(v, ahora) === "enviada" && v.vence - ahora <= 86400000,
    ).length,
  };
}
