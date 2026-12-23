import assert from "node:assert/strict";
import { test } from "node:test";
import {
  archivoPle,
  estadoResultados,
  hojasContables,
  situacionFinanciera,
  type EstadosFinancieros,
  type LibroDiario,
} from "../src/lib/sistema/contabilidad.ts";
import {
  csvDeTabla,
  filtrarFilas,
  hojaDeTabla,
  ordenarFilas,
  sumarColumnas,
  type ColumnaTabla,
} from "../src/lib/sistema/tabla.ts";
import { crearXlsx } from "../src/lib/sistema/xlsx.ts";

const columnas: ColumnaTabla[] = [
  { id: "fecha", titulo: "Fecha", tipo: "fecha" },
  { id: "cliente", titulo: "Cliente" },
  { id: "estado", titulo: "Estado", tipo: "opcion" },
  { id: "total", titulo: "Total", tipo: "dinero", total: true },
];
const filas = [
  { fecha: "2026-03-02", cliente: "José Pérez", estado: "Pagada", total: 0.1 },
  { fecha: "2026-03-10", cliente: "Ana Díaz", estado: "Pendiente", total: 0.2 },
  { fecha: "2026-03-20", cliente: "=1+1", estado: "Pagada", total: null },
];

test("la tabla busca sin tildes, filtra por rango y lista, ordena y suma sin arrastre", () => {
  const f = (q: string, filtros = {}) =>
    filtrarFilas(filas, columnas, q, filtros).map((x) => x.cliente);
  assert.deepEqual(f("perez jose"), ["José Pérez"]);
  assert.deepEqual(f("", { "fecha:desde": "2026-03-05" }), [
    "Ana Díaz",
    "=1+1",
  ]);
  assert.deepEqual(f("", { "total:hasta": "0,15" }), ["José Pérez"]);
  assert.equal(f("", { "total:desde": "-" }).length, 2);
  assert.deepEqual(f("", { estado: "Pagada" }), ["José Pérez", "=1+1"]);
  const orden = (descendente: boolean) =>
    ordenarFilas(filas, columnas, { columna: "total", descendente }).map(
      (x) => x.total,
    );
  assert.deepEqual(orden(false), [0.1, 0.2, null]);
  assert.deepEqual(orden(true), [0.2, 0.1, null]);
  assert.equal(sumarColumnas(filas, columnas).total, 0.3);
});

test("exporta exactamente lo visible: Excel con formatos y CSV sin fórmulas", () => {
  const hoja = hojaDeTabla("Ventas", columnas, filas);
  assert.deepEqual(hoja.filas.at(-1), ["Total", null, null, 0.3]);
  const xml = new TextDecoder().decode(crearXlsx([hoja]));
  assert.match(xml, /<c r="A2" s="3"><v>46083<\/v>/); // 02/03/2026
  assert.match(xml, /<c r="D2" s="2"><v>0.1<\/v>/);
  assert.match(xml, /<c r="D5" s="4"><v>0.3<\/v>/);
  assert.match(xml, /<autoFilter ref="A1:D4"\/>/);
  assert.match(xml, /state="frozen"/);
  const csv = csvDeTabla(columnas.slice(1, 2), filas);
  assert.equal(csv, "﻿Cliente\r\nJosé Pérez\r\nAna Díaz\r\n'=1+1\r\n");
});

const estados: EstadosFinancieros = {
  periodo: "2026-03",
  cerrado: false,
  resultados: [
    {
      cuenta: "6011",
      nombre: "Compras",
      mes: -200,
      mes_anterior: 0,
      anio: -200,
    },
    {
      cuenta: "6111",
      nombre: "Variación",
      mes: 200,
      mes_anterior: 0,
      anio: 200,
    },
    {
      cuenta: "635",
      nombre: "Alquileres",
      mes: -30,
      mes_anterior: 0,
      anio: -30,
    },
    { cuenta: "6911", nombre: "Costo", mes: -20, mes_anterior: 0, anio: -20 },
    {
      cuenta: "7041",
      nombre: "Servicios",
      mes: 100,
      mes_anterior: 5,
      anio: 105,
    },
    { cuenta: "881", nombre: "Renta", mes: -10, mes_anterior: 0, anio: -10 },
  ],
  situacion: [
    { cuenta: "1041", nombre: "Banco", saldo: -40 },
    { cuenta: "1212", nombre: "Por cobrar", saldo: 118 },
    { cuenta: "2011", nombre: "Mercaderías", saldo: 180 },
    { cuenta: "395", nombre: "Depreciación acumulada", saldo: -5 },
    { cuenta: "40111", nombre: "IGV", saldo: 18 },
    { cuenta: "4212", nombre: "Por pagar", saldo: -236 },
    { cuenta: "591", nombre: "Resultados acumulados", saldo: 10 },
  ],
  resultado_anio: 45,
  resultado_anteriores: 0,
};

test("los estados financieros agrupan cuentas y ubican los saldos contrarios", () => {
  const r = Object.fromEntries(
    estadoResultados(estados)
      .filter((l) => l.nivel !== "cuenta")
      .map((l) => [l.texto, l.valores]),
  );
  assert.deepEqual(r["Ventas netas"], [100, 5, 105]);
  assert.deepEqual(r["Utilidad bruta"], [80, 5, 85]);
  assert.deepEqual(r["Resultado antes de impuestos"], [50, 5, 55]);
  assert.deepEqual(r["Resultado neto"], [40, 5, 45]);
  const s = situacionFinanciera(estados);
  // Sobregiro al pasivo y crédito fiscal al activo.
  assert.ok(s.pasivoPatrimonio.some((l) => l.cuenta === "1041"));
  assert.ok(s.activo.some((l) => l.cuenta === "40111"));
  assert.equal(s.activo.at(-1)?.valores[0], 311);
  assert.equal(s.diferencia, 0);
});

const diario: LibroDiario = {
  desde: "2026-03",
  hasta: "2026-03",
  cerrado: true,
  debe: 118,
  haber: 118,
  asientos: 1,
  filas: [
    ["1212", 118, 0],
    ["40111", 0, 18],
    ["7041", 0, 100],
  ].map(([cuenta, debe, haber], i) => ({
    periodo: "2026-03",
    asiento: 1,
    linea: i + 1,
    fecha: "2026-03-02",
    origen: "venta",
    origen_id: "x",
    documento: "V-1",
    comprobante: "01|F001|25",
    glosa: "Venta | con\nsalto",
    cuenta: String(cuenta),
    nombre: `Cuenta ${cuenta}`,
    debe: Number(debe),
    haber: Number(haber),
    tercero: "Empresa Ficticia",
    tercero_documento: "20000000011",
  })),
};

test("el texto para el PLE respeta el número de campos y no filtra separadores", () => {
  const d = archivoPle("050100", "20000000011", diario);
  assert.equal(d.nombre, "LE2000000001120260300050100001111.txt");
  assert.equal(d.nombre.length, 37);
  const lineas = d.contenido.trimEnd().split("\r\n");
  assert.equal(lineas.length, 3);
  for (const l of lineas) assert.equal(l.split("|").length, 22); // 21 campos y cierre
  assert.equal(
    lineas[0],
    "20260300|202603000001|M0001|1212|||PEN|6|20000000011|01|F001|25|02/03/2026||02/03/2026|Venta con salto||118.00|0.00||1|",
  );
  const plan = archivoPle("050300", "20000000011", diario).contenido;
  assert.equal(plan.split("\r\n")[0].split("|").length, 9);
  assert.match(
    archivoPle("060100", "20000000011", { ...diario, filas: [] }).nombre,
    /0601000010\d\d\.txt$|060100001011\.txt$/,
  );
});

test("el paquete del contador lleva los cuatro libros", () => {
  const hojas = hojasContables(diario, { cerrado: true, filas: [] }, estados);
  assert.deepEqual(
    hojas.map((h) => h.nombre),
    [
      "Balance comprobación",
      "Resultados",
      "Situación financiera",
      "Libro diario",
    ],
  );
  assert.ok(crearXlsx(hojas).length > 1000);
});
