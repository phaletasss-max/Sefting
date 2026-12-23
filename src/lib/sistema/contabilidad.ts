/**
 * Contabilidad (PT-33), sin dependencias de Next: lectura de las respuestas de la base,
 * armado de los estados financieros, libros en Excel y archivos de texto para el PLE.
 */
import { z } from "zod";
import type { ColumnaTabla, FilaTabla } from "./tabla.ts";
import { hojaDeTabla } from "./tabla.ts";
import type { Hoja } from "./xlsx.ts";

const n = z.coerce.number();
const texto = z.string().nullable();

export const origenes: Record<string, string> = {
  apertura: "Saldo inicial",
  venta: "Venta",
  cobro: "Cobro",
  devolucion: "Devolución",
  adelanto: "Adelanto",
  compra: "Compra",
  pago: "Pago",
  cxp: "Cuenta por pagar",
  caja: "Caja",
  banco: "Banco",
  inventario: "Inventario",
  manual: "Asiento manual",
};

export const libroDiario = z.object({
  desde: z.string(),
  hasta: z.string(),
  cerrado: z.boolean(),
  debe: n,
  haber: n,
  asientos: n,
  filas: z.array(
    z.object({
      periodo: z.string(),
      asiento: n,
      linea: n,
      fecha: z.string(),
      origen: z.string(),
      origen_id: z.string(),
      documento: z.string(),
      comprobante: texto,
      glosa: z.string(),
      cuenta: z.string(),
      nombre: z.string(),
      debe: n,
      haber: n,
      tercero: texto,
      tercero_documento: texto,
    }),
  ),
});
export type LibroDiario = z.infer<typeof libroDiario>;

export const libroMayor = z.object({
  cuenta: z.string(),
  nombre: z.string(),
  inicial: n,
  filas: z.array(
    z.object({
      periodo: z.string(),
      asiento: n,
      linea: n,
      fecha: z.string(),
      origen: z.string(),
      origen_id: z.string(),
      documento: z.string(),
      glosa: z.string(),
      tercero: texto,
      debe: n,
      haber: n,
      saldo: n,
    }),
  ),
});

export const balanceComprobacion = z.object({
  cerrado: z.boolean(),
  filas: z.array(
    z.object({
      cuenta: z.string(),
      nombre: z.string(),
      inicial: n,
      debe: n,
      haber: n,
      final: n,
    }),
  ),
});
export type BalanceComprobacion = z.infer<typeof balanceComprobacion>;

export const estadosFinancieros = z.object({
  periodo: z.string(),
  cerrado: z.boolean(),
  resultados: z.array(
    z.object({
      cuenta: z.string(),
      nombre: z.string(),
      mes: n,
      mes_anterior: n,
      anio: n,
    }),
  ),
  situacion: z.array(
    z.object({ cuenta: z.string(), nombre: z.string(), saldo: n }),
  ),
  resultado_anio: n,
  resultado_anteriores: n,
});
export type EstadosFinancieros = z.infer<typeof estadosFinancieros>;

export const clasificacionContable = z.object({
  periodo: z.string(),
  cerrado: z.boolean(),
  filas: z.array(
    z.object({
      origen: z.enum(["caja", "banco", "cxp"]),
      id: z.string(),
      fecha: z.string(),
      naturaleza: z.enum(["ingreso", "egreso"]),
      documento: z.string(),
      concepto: z.string(),
      importe: n,
      cuenta: z.string(),
      con_igv: z.boolean(),
      fuente: z.enum(["manual", "regla", "pendiente"]),
    }),
  ),
});
export type MovimientoClasificable = z.infer<
  typeof clasificacionContable
>["filas"][number];

export const controlContable = z.object({
  periodo: z.string(),
  cerrado: z.boolean(),
  ultimo_cerrado: texto,
  controles: z.array(
    z.object({
      clave: z.string(),
      estado: z.enum(["ok", "aviso", "bloqueo"]),
      cantidad: n,
      importe: n,
    }),
  ),
});
export type ControlContable = z.infer<
  typeof controlContable
>["controles"][number];

/** Qué revisa cada control, cómo se resuelve y a dónde ir. */
export const textosControl: Record<
  string,
  { titulo: string; ayuda: string; ruta?: string }
> = {
  mes_terminado: {
    titulo: "El mes ya terminó",
    ayuda: "Espera al último día del mes para cerrarlo.",
  },
  meses_anteriores: {
    titulo: "Meses anteriores cerrados",
    ayuda: "Hay meses anteriores con movimientos sin cerrar: ciérralos antes.",
  },
  asientos_cuadrados: {
    titulo: "Asientos cuadrados",
    ayuda: "Hay asientos con el debe distinto del haber.",
    ruta: "/sistema/contabilidad/diario",
  },
  por_clasificar: {
    titulo: "Gastos e ingresos clasificados",
    ayuda: "Elige la cuenta de los movimientos pendientes.",
    ruta: "/sistema/contabilidad/clasificar",
  },
  turnos_abiertos: {
    titulo: "Turnos de caja cerrados",
    ayuda: "Quedan turnos de caja abiertos de este mes o de meses anteriores.",
    ruta: "/sistema/caja",
  },
  ventas_sin_comprobante: {
    titulo: "Ventas con comprobante",
    ayuda:
      "Hay ventas sin boleta ni factura emitida. Cuentan en los libros: revísalas antes de declarar.",
    ruta: "/sistema/declaracion",
  },
  compras_sin_comprobante: {
    titulo: "Compras con RUC y comprobante",
    ayuda: "Sin RUC o comprobante del proveedor no se usa el IGV como crédito.",
    ruta: "/sistema/compras",
  },
  bancos_sin_conciliar: {
    titulo: "Bancos conciliados",
    ayuda: "Compara el saldo del extracto con el del sistema.",
    ruta: "/sistema/caja/bancos",
  },
  efectivo_en_transito: {
    titulo: "Sin dinero en tránsito",
    ayuda:
      "Hay cobros o pagos con tarjeta, billetera o transferencia que no se registraron en el banco.",
    ruta: "/sistema/caja/bancos",
  },
  inventario_kardex: {
    titulo: "Inventario igual al kardex",
    ayuda:
      "El saldo contable difiere del kardex sin IGV. Suele deberse a compras sin crédito fiscal o a meses anteriores al kardex: ajústalo con un asiento.",
    ruta: "/sistema/inventario/kardex/valorizado",
  },
  cambios_tras_cierre: {
    titulo: "Sin cambios después del cierre",
    ayuda:
      "Alguna operación de este mes cambió después de cerrarlo. El libro cerrado no se modifica: reábrelo si corresponde.",
  },
};

export const tiposAsiento = {
  apertura: "Apertura",
  planilla: "Planilla",
  depreciacion: "Depreciación",
  provision: "Provisión",
  impuestos: "Impuestos",
  ajuste: "Ajuste",
  otro: "Otro",
} as const;
export type TipoAsiento = keyof typeof tiposAsiento;

/** Asientos frecuentes: solo las cuentas; los importes los pone quien registra. */
export const plantillasAsiento: {
  id: string;
  nombre: string;
  tipo: TipoAsiento;
  glosa: string;
  lineas: string[];
}[] = [
  {
    id: "planilla",
    nombre: "Planilla del mes",
    tipo: "planilla",
    glosa: "Planilla de remuneraciones del mes",
    lineas: ["621", "627", "4031", "4032", "407", "411"],
  },
  {
    id: "pago-planilla",
    nombre: "Pago de planilla por banco",
    tipo: "planilla",
    glosa: "Pago de remuneraciones",
    lineas: ["411", "1041"],
  },
  {
    id: "beneficios",
    nombre: "Provisión de beneficios (CTS, gratificación, vacaciones)",
    tipo: "provision",
    glosa: "Provisión de beneficios sociales del mes",
    lineas: ["629", "415"],
  },
  {
    id: "depreciacion",
    nombre: "Depreciación del mes",
    tipo: "depreciacion",
    glosa: "Depreciación de activos fijos del mes",
    lineas: ["681", "395"],
  },
  {
    id: "activo",
    nombre: "Compra de activo fijo",
    tipo: "otro",
    glosa: "Compra de activo fijo",
    lineas: ["336", "40111", "469"],
  },
  {
    id: "renta-anual",
    nombre: "Impuesto a la renta anual",
    tipo: "impuestos",
    glosa: "Impuesto a la renta del ejercicio",
    lineas: ["881", "40171"],
  },
  {
    id: "apertura",
    nombre: "Asiento de apertura",
    tipo: "apertura",
    glosa: "Asiento de apertura",
    lineas: ["336", "451", "501"],
  },
];

// ---------------------------------------------------------------- Estados financieros

export type LineaEstado = {
  texto: string;
  cuenta?: string;
  nivel: "cuenta" | "subtotal" | "total";
  valores: number[];
};
const centimos = (valor: number) => Math.round(valor * 100) / 100;
const empieza = (cuenta: string, prefijos: string[]) =>
  prefijos.some((p) => cuenta.startsWith(p));

/** Estado de resultados: del mes, del mes anterior y acumulado del año. */
export function estadoResultados(e: EstadosFinancieros): LineaEstado[] {
  const usadas = new Set<string>();
  const lineas: LineaEstado[] = [];
  let acumulado = [0, 0, 0];
  const grupo = (prefijos: string[] | null) => {
    const filas = e.resultados.filter(
      (f) =>
        !usadas.has(f.cuenta) &&
        (prefijos === null || empieza(f.cuenta, prefijos)),
    );
    for (const f of filas) {
      usadas.add(f.cuenta);
      const valores = [f.mes, f.mes_anterior, f.anio];
      acumulado = acumulado.map((v, i) => centimos(v + valores[i]));
      lineas.push({
        texto: f.nombre,
        cuenta: f.cuenta,
        nivel: "cuenta",
        valores,
      });
    }
  };
  const corte = (titulo: string, nivel: "subtotal" | "total") =>
    lineas.push({ texto: titulo, nivel, valores: acumulado });
  grupo(["70", "71", "72", "74"]);
  corte("Ventas netas", "subtotal");
  // Compras y su variación se compensan: queda el costo de lo vendido.
  grupo(["60", "61", "69"]);
  corte("Utilidad bruta", "subtotal");
  grupo(["62", "63", "64", "65", "68", "73", "75"]);
  corte("Resultado de operación", "subtotal");
  grupo(["66", "67", "76", "77", "78", "79"]);
  corte("Resultado antes de impuestos", "subtotal");
  grupo(null);
  corte("Resultado neto", "total");
  return lineas;
}

/**
 * Estado de situación financiera. Una cuenta del elemento 1 con saldo acreedor pasa al pasivo
 * y una del elemento 4 con saldo deudor (por ejemplo, crédito fiscal de IGV) al activo.
 */
export function situacionFinanciera(e: EstadosFinancieros) {
  const lado = (
    filtro: (cuenta: string, saldo: number) => boolean,
    s: 1 | -1,
  ) =>
    e.situacion
      .filter((f) => filtro(f.cuenta, f.saldo))
      .map((f): LineaEstado => ({
        texto: f.nombre,
        cuenta: f.cuenta,
        nivel: "cuenta",
        valores: [centimos(f.saldo * s)],
      }));
  const suma = (l: LineaEstado[]) =>
    centimos(l.reduce((s, x) => s + x.valores[0], 0));
  const corriente = lado(
    (c, s) => c[0] === "2" || ((c[0] === "1" || c[0] === "4") && s > 0),
    1,
  );
  const fijo = lado((c) => c[0] === "3", 1);
  const pasivo = lado((c, s) => (c[0] === "1" || c[0] === "4") && s < 0, -1);
  const patrimonio: LineaEstado[] = [
    ...lado((c) => c[0] === "5", -1),
    ...(e.resultado_anteriores
      ? [
          {
            texto: "Resultados de años anteriores",
            nivel: "cuenta" as const,
            valores: [e.resultado_anteriores],
          },
        ]
      : []),
    {
      texto: "Resultado del ejercicio",
      nivel: "cuenta",
      valores: [e.resultado_anio],
    },
  ];
  const total = (titulo: string, valor: number): LineaEstado => ({
    texto: titulo,
    nivel: "total",
    valores: [valor],
  });
  const sub = (titulo: string, valor: number): LineaEstado => ({
    texto: titulo,
    nivel: "subtotal",
    valores: [valor],
  });
  const totalActivo = centimos(suma(corriente) + suma(fijo));
  const totalOtro = centimos(suma(pasivo) + suma(patrimonio));
  return {
    activo: [
      ...corriente,
      sub("Activo corriente", suma(corriente)),
      ...fijo,
      sub("Activo no corriente", suma(fijo)),
      total("Total activo", totalActivo),
    ],
    pasivoPatrimonio: [
      ...pasivo,
      sub("Total pasivo", suma(pasivo)),
      ...patrimonio,
      sub("Total patrimonio", suma(patrimonio)),
      total("Total pasivo y patrimonio", totalOtro),
    ],
    diferencia: centimos(totalActivo - totalOtro),
  };
}

// ---------------------------------------------------------------- Tablas y Excel

export const columnasDiario: ColumnaTabla[] = [
  { id: "asiento", titulo: "Asiento", ancho: 14 },
  { id: "fecha", titulo: "Fecha", tipo: "fecha" },
  { id: "origen", titulo: "Origen", tipo: "opcion", ancho: 18 },
  { id: "documento", titulo: "Documento", enlace: "ruta", ancho: 18 },
  { id: "comprobante", titulo: "Comprobante", oculta: true, ancho: 18 },
  { id: "glosa", titulo: "Glosa", ancho: 44 },
  { id: "tercero", titulo: "Cliente o proveedor", oculta: true, ancho: 32 },
  { id: "tercero_documento", titulo: "RUC o DNI", oculta: true, ancho: 14 },
  { id: "cuenta", titulo: "Cuenta", ancho: 10 },
  { id: "nombre", titulo: "Nombre de la cuenta", ancho: 40 },
  { id: "debe", titulo: "Debe", tipo: "dinero", total: true },
  { id: "haber", titulo: "Haber", tipo: "dinero", total: true },
];
export const columnasMayor: ColumnaTabla[] = [
  ...columnasDiario.filter((c) =>
    ["asiento", "fecha", "origen", "documento", "glosa", "tercero"].includes(
      c.id,
    ),
  ),
  { id: "debe", titulo: "Debe", tipo: "dinero", total: true },
  { id: "haber", titulo: "Haber", tipo: "dinero", total: true },
  { id: "saldo", titulo: "Saldo", tipo: "dinero" },
];
export const columnasBalance: ColumnaTabla[] = [
  { id: "cuenta", titulo: "Cuenta", enlace: "ruta", ancho: 10 },
  { id: "nombre", titulo: "Nombre", ancho: 44 },
  { id: "elemento", titulo: "Elemento", tipo: "opcion", ancho: 22 },
  {
    id: "inicial_deudor",
    titulo: "Inicial deudor",
    tipo: "dinero",
    total: true,
  },
  {
    id: "inicial_acreedor",
    titulo: "Inicial acreedor",
    tipo: "dinero",
    total: true,
  },
  { id: "debe", titulo: "Debe", tipo: "dinero", total: true },
  { id: "haber", titulo: "Haber", tipo: "dinero", total: true },
  { id: "deudor", titulo: "Saldo deudor", tipo: "dinero", total: true },
  { id: "acreedor", titulo: "Saldo acreedor", tipo: "dinero", total: true },
];

const elementos: Record<string, string> = {
  "1": "1 Activo disponible",
  "2": "2 Existencias",
  "3": "3 Activo no corriente",
  "4": "4 Pasivo",
  "5": "5 Patrimonio",
  "6": "6 Gastos",
  "7": "7 Ingresos",
  "8": "8 Resultados",
  "9": "9 Analítica",
};

/** Asiento con su periodo: el número se reinicia cada mes. */
export const numeroAsiento = (periodo: string, asiento: number) =>
  `${periodo}/${String(asiento).padStart(4, "0")}`;

/** Pantalla donde se ve la operación que originó el asiento. */
export function rutaOrigen(origen: string, id: string) {
  if (origen === "venta") return `/sistema/ventas/${id}`;
  if (origen === "manual") return `/sistema/contabilidad/asientos#a-${id}`;
  return null;
}

export const filasDiario = (d: LibroDiario): FilaTabla[] =>
  d.filas.map((f) => ({
    asiento: numeroAsiento(f.periodo, f.asiento),
    fecha: f.fecha,
    origen: origenes[f.origen] ?? f.origen,
    documento: f.documento,
    comprobante: f.comprobante?.split("|").slice(-2).join("-") ?? null,
    glosa: f.glosa,
    tercero: f.tercero,
    tercero_documento: f.tercero_documento,
    cuenta: f.cuenta,
    nombre: f.nombre,
    debe: f.debe || null,
    haber: f.haber || null,
    ruta: rutaOrigen(f.origen, f.origen_id),
  }));

export const filasBalance = (
  b: BalanceComprobacion,
  ruta?: (cuenta: string) => string,
): FilaTabla[] =>
  b.filas.map((f) => ({
    cuenta: f.cuenta,
    nombre: f.nombre,
    elemento: elementos[f.cuenta[0]] ?? f.cuenta[0],
    inicial_deudor: Math.max(f.inicial, 0) || null,
    inicial_acreedor: Math.max(-f.inicial, 0) || null,
    debe: f.debe || null,
    haber: f.haber || null,
    deudor: Math.max(f.final, 0) || null,
    acreedor: Math.max(-f.final, 0) || null,
    ruta: ruta?.(f.cuenta) ?? null,
  }));

const hojaEstado = (
  nombre: string,
  titulos: string[],
  lineas: LineaEstado[],
): Hoja => ({
  nombre,
  anchos: [10, 46, ...titulos.map(() => 18)],
  formatos: ["texto", "texto", ...titulos.map(() => "dinero" as const)],
  negritas: lineas.flatMap((l, i) => (l.nivel === "cuenta" ? [] : [i + 1])),
  filas: [
    ["Cuenta", "Concepto", ...titulos],
    ...lineas.map((l) => [l.cuenta ?? null, l.texto, ...l.valores]),
  ],
});

/** Hojas de los libros y estados de un mes: el paquete que recibe el contador. */
export function hojasContables(
  diario: LibroDiario,
  balance: BalanceComprobacion,
  estados: EstadosFinancieros,
): Hoja[] {
  const s = situacionFinanciera(estados);
  return [
    hojaDeTabla("Balance comprobación", columnasBalance, filasBalance(balance)),
    hojaEstado(
      "Resultados",
      ["Mes", "Mes anterior", "Acumulado del año"],
      estadoResultados(estados),
    ),
    hojaEstado(
      "Situación financiera",
      ["Saldo"],
      [...s.activo, ...s.pasivoPatrimonio],
    ),
    hojaDeTabla("Libro diario", columnasDiario, filasDiario(diario)),
  ];
}

// ---------------------------------------------------------------- PLE (texto)

export const librosPle = {
  "050100": "Libro Diario (5.1)",
  "050300": "Plan contable (5.3)",
  "060100": "Libro Mayor (6.1)",
} as const;
export type LibroPle = keyof typeof librosPle;

const limpio = (valor: string | null, largo: number) =>
  (valor ?? "")
    .replace(/[|\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, largo);
const fechaPle = (f: string) => f.split("-").reverse().join("/");

/** Tipo, serie y número del comprobante: los propios vienen completos; el del proveedor, como texto. */
function comprobantePle(valor: string | null) {
  const propio = /^(0[13])\|([A-Z0-9]{4})\|(\d+)$/.exec(valor ?? "");
  if (propio) return propio.slice(1);
  const ajeno = /^([FEB][A-Z0-9]{3})-0*(\d{1,8})$/.exec(valor ?? "");
  if (ajeno) return [ajeno[1][0] === "B" ? "03" : "01", ajeno[1], ajeno[2]];
  return ["00", "", limpio(valor, 20) || "0"];
}

/**
 * Archivo de texto de un mes con el orden de campos del PLE. Es un borrador: el contador lo
 * valida en el programa de SUNAT antes de presentarlo. El plan 5.3 usa el código 01 (PCGE).
 */
export function archivoPle(
  libro: LibroPle,
  ruc: string,
  diario: LibroDiario,
): { nombre: string; contenido: string } {
  const periodo = `${diario.desde.replace("-", "")}00`;
  const linea = (campos: string[]) => campos.join("|") + "|";
  const lineas =
    libro === "050300"
      ? [...new Map(diario.filas.map((f) => [f.cuenta, f.nombre]))]
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([cuenta, nombre]) =>
            linea([
              periodo,
              cuenta,
              limpio(nombre, 100),
              "01",
              "PLAN CONTABLE GENERAL EMPRESARIAL",
              "",
              "",
              "1",
            ]),
          )
      : diario.filas
          .slice()
          .sort((a, b) =>
            libro === "060100" && a.cuenta !== b.cuenta
              ? a.cuenta < b.cuenta
                ? -1
                : 1
              : a.asiento - b.asiento || a.linea - b.linea,
          )
          .map((f) => {
            const doc = f.tercero_documento ?? "";
            const tipoDoc = /^\d{11}$/.test(doc)
              ? "6"
              : /^\d{8}$/.test(doc)
                ? "1"
                : "";
            const [tipo, serie, numero] = comprobantePle(f.comprobante);
            return linea([
              periodo,
              `${diario.desde.replace("-", "")}${String(f.asiento).padStart(6, "0")}`,
              `M${String(f.linea).padStart(4, "0")}`,
              f.cuenta,
              "",
              "",
              "PEN",
              tipoDoc,
              tipoDoc ? doc : "",
              tipo,
              serie,
              numero,
              fechaPle(f.fecha),
              "",
              fechaPle(f.fecha),
              limpio(f.glosa, 200),
              "",
              f.debe.toFixed(2),
              f.haber.toFixed(2),
              "",
              "1",
            ]);
          });
  return {
    // Oportunidad 00 · empresa operativa 1 · con información 1/0 · soles 1 · generado por PLE 1.
    nombre: `LE${ruc}${periodo}${libro}001${lineas.length ? 1 : 0}11.txt`,
    contenido: lineas.map((l) => l + "\r\n").join(""),
  };
}
