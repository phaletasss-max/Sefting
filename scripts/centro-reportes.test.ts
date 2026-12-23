import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { centroReportes } from "../src/lib/sistema/centro-reportes.ts";
import {
  compararMeses,
  periodosConsulta,
  variacion,
} from "../src/lib/sistema/comparativo.ts";
import {
  proyectarFlujo,
  sumarDias,
  tramoFlujo,
  type Movimiento,
} from "../src/lib/sistema/flujo-caja.ts";
import { rutaPermitidaAlmacen } from "../src/lib/sistema/menu.ts";

const panel = "src/app/(sistema)/sistema/(panel)/";

test("centro de reportes: cada enlace existe y cada rol ve lo suyo", () => {
  const de = (rol: string) =>
    centroReportes("2026-02", rol, "2026-12-23").flatMap((g) => g.reportes);
  for (const r of de("admin")) {
    if (r.ruta) {
      const base = r.ruta.split("?")[0].replace("/sistema/", "");
      assert.ok(existsSync(`${panel}${base}/page.tsx`), r.ruta);
    }
    for (const f of r.formatos) {
      const base = f.href.split("?")[0].replace("/sistema/", "");
      assert.ok(existsSync(`${panel}${base}/route.ts`), f.href);
    }
  }
  assert.ok(de("admin").some((r) => r.ruta?.includes("hasta=2026-02-28")));
  assert.deepEqual(
    de("vendedor").map((r) => r.titulo),
    ["Ventas", "Cuentas por cobrar"],
  );
  assert.ok(!de("caja").some((r) => r.titulo === "Paquete del contador"));
  assert.equal(de("mecanico").length + de("almacen").length, 0);
  assert.equal(rutaPermitidaAlmacen("/sistema/pendientes"), true);
  assert.equal(rutaPermitidaAlmacen("/sistema/reportes"), false);
});

test("flujo de caja: lo vencido por pagar resta y lo atrasado por cobrar no suma", () => {
  const hoy = "2026-12-23";
  const m = (
    tipo: "cobro" | "pago",
    fecha: string,
    importe: number,
  ): Movimiento => ({
    tipo,
    fecha,
    importe,
    documento: "D",
    tercero: "T",
    ruta: "/",
  });
  assert.equal(sumarDias("2026-12-23", 30), "2027-01-22");
  assert.deepEqual(
    [
      "2026-12-22",
      hoy,
      "2027-01-22",
      "2027-01-23",
      "2027-03-23",
      "2027-03-24",
    ].map((f) => tramoFlujo(f, hoy)),
    [null, 0, 0, 1, 2, 3],
  );
  const f = proyectarFlujo(
    1000.1,
    [
      m("cobro", "2026-12-01", 500),
      m("cobro", "2027-01-10", 200.2),
      m("pago", "2026-12-20", 300),
      m("pago", "2027-02-01", 1000),
    ],
    hoy,
  );
  assert.deepEqual(
    [f.inicial, f.pagosVencidos, f.cobrosAtrasados],
    [700.1, 300, 500],
  );
  assert.deepEqual(
    f.tramos.map((t) => t.saldo),
    [900.3, -99.7, -99.7, -99.7],
  );
});

test("comparativo: 13 meses en orden, con costo y gastos en positivo", () => {
  assert.deepEqual(periodosConsulta("2026-02").slice(0, 2), [
    "2026-02",
    "2025-12",
  ]);
  const cuenta = (codigo: string, mes: number, mes_anterior: number) => ({
    cuenta: codigo,
    nombre: codigo,
    mes,
    mes_anterior,
    anio: 0,
  });
  const datos = periodosConsulta("2026-02").map((periodo, k) => ({
    periodo,
    cerrado: false,
    resultados: [
      cuenta("7041", 1000 + k, 900 + k),
      cuenta("691", -400, -300),
      cuenta("639", -100, 0),
    ],
    situacion: [],
    resultado_anio: 0,
    resultado_anteriores: 0,
  }));
  const r = compararMeses("2026-02", datos);
  assert.equal(r.length, 13);
  assert.deepEqual([r[0].periodo, r[12].periodo], ["2025-02", "2026-02"]);
  assert.deepEqual(r[12], {
    periodo: "2026-02",
    ventas: 1000,
    costo: 400,
    bruta: 600,
    gastos: 100,
    operacion: 500,
    resultado: 500,
  });
  assert.equal(r[11].ventas, 900);
  assert.equal(variacion(110, 100), 10);
  assert.equal(variacion(-50, -100), 50);
  assert.equal(variacion(5, 0), null);
});
