import { z } from "zod";
import { filaKardex, fechaKardex, diaKardex } from "./kardex.ts";
import type { Celda, Hoja } from "./xlsx.ts";

const fila = filaKardex.extend({
  producto: z.string().min(1),
  almacen: z.string().min(1),
  nombre: z.string(),
  unidad: z.string().nullable(),
  ajuste_valor: z.coerce.number(),
});
export const registrosRevision = z.array(fila).max(20000);
type Registro = z.infer<typeof fila>;

export function mesInventario(mes: string, hoy = new Date()) {
  const actual = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(hoy).slice(0, 7);
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(mes) && mes >= "1900-01" && mes < actual ? mes + "-01" : null;
}

const comunes = ["Periodo", "CUO", "Correlativo contable", "Anexo RUC", "Catálogo", "Tipo existencia",
  "Código existencia", "Catálogo internacional", "Código internacional", "Fecha documento",
  "Tipo documento", "Serie documento", "Número documento", "Tipo operación", "Descripción", "Unidad SUNAT"];
const controles = ["Producto", "Almacén ERP", "Unidad ERP", "Fecha movimiento", "Fila", "Movimiento ID",
  "Referencia ERP", "Documento ERP", "Entrada", "Salida", "Saldo cantidad", "Costo promedio",
  "Saldo valor", "Ajuste valor", "Observación"];
export function hojasInventarioRevision(mes: string, datos: Registro[]): Hoja[] {
  const fisico: Celda[][] = [[...comunes, "Entrada", "Salida", "Estado"]];
  const valor: Celda[][] = [[...comunes, "Método", "Entrada", "Costo unitario entrada",
    "Costo total entrada", "Salida", "Costo unitario salida", "Costo total salida",
    "Saldo cantidad", "Saldo costo unitario", "Saldo valor", "Estado"]];
  const control: Celda[][] = [controles];
  for (const f of datos) {
    const inicial = f.fila === "inicial";
    const fecha = inicial ? diaKardex(mes + "-01") : f.fila === "final" ? "" : fechaKardex(f.fecha);
    const entrada = inicial ? f.saldo_cantidad : f.entrada ?? 0;
    const salida = inicial ? 0 : -(f.salida ?? 0);
    const comunesFila: Celda[] = [
      mes.replace("-", "") + "00", null, null, null, null, null, f.producto, null, null,
      null, inicial ? "00" : f.documento_tipo, f.documento_serie, f.documento_numero,
      inicial ? "16" : f.tipo_sunat, f.nombre, null,
    ];
    if (f.fila !== "final") {
      fisico.push([...comunesFila, entrada, salida, null]);
      valor.push([...comunesFila, null, entrada, inicial ? f.costo_promedio : entrada ? f.costo_unitario : 0,
        inicial ? f.saldo_valor : entrada ? f.costo_total : 0, salida, salida ? f.costo_unitario : 0,
        salida ? -(f.costo_total ?? 0) : 0, f.saldo_cantidad, f.costo_promedio, f.saldo_valor, null]);
    }
    const notas = [
      f.fila === "final" ? "Control de cierre; no es una operación" : "Completar metadatos contables y fecha documental",
      f.documento_tipo === "00" && ["01","02","05","06"].includes(f.tipo_sunat ?? "") ? "Revisar sustento fiscal" : "",
      f.ajuste_valor !== 0 ? "Conciliar ajuste de valorización" : "",
      !Number.isInteger(Math.round(Math.abs(entrada) * 10000) / 100) ||
        !Number.isInteger(Math.round(Math.abs(salida) * 10000) / 100) ? "Revisar precisión de unidades 12.1" : "",
    ].filter(Boolean).join("; ");
    control.push([f.producto, f.almacen, f.unidad, fecha, f.fila, f.id, f.referencia, f.documento,
      f.fila === "final" ? null : entrada, f.fila === "final" ? null : salida,
      f.saldo_cantidad, f.costo_promedio, f.saldo_valor, f.ajuste_valor, notas]);
  }
  return [
    { nombre: "LEER - borrador", filas: [
      ["Exportación de revisión contable", "NO es archivo PLE ni declaración fiscal"],
      ["Periodo", mes], ["Filas fuente", datos.length],
      ["Pendiente", "CUO, correlativo, establecimiento, catálogos, tipo de existencia, unidad SUNAT, fecha documental, método y estado fiscal."],
      ["Identificación", "Las filas de formatos y control (excepto cierres) conservan el mismo orden. El almacén y los UUID son referencias ERP, no identificadores fiscales."],
      ["Fuente", "Kardex valorizado; revisar ajustes de valor y documentos internos antes de declarar."],
      ["Referencia", "https://www.sunat.gob.pe/legislacion/superin/2020/anexos-108-2020.pdf"],
    ], anchos: [30, 115] },
    { nombre: "12.1 revision", filas: fisico },
    { nombre: "13.1 revision", filas: valor },
    { nombre: "Control ERP", filas: control },
  ];
}
