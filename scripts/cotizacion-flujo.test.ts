import assert from "node:assert/strict";
import { test } from "node:test";
import {
  crearVersion,
  transicion,
  estadoEn,
  resumenComercial,
  type BorradorComercial,
  type AccionComercial,
  type VersionComercial,
} from "../src/lib/sistema/cotizacion-flujo.ts";
const dia = 86400000;
const d: BorradorComercial = {
  origen: "taller",
  cliente: "Cliente ficticio",
  placa: "ABC123",
  vigencia: "7",
  condiciones: "Prueba",
  garantia: "",
  tasa: "18",
  lineas: [
    {
      descripcion: "Servicio",
      cantidad: "1",
      unidad: "NIU",
      precio: "118",
      descuento: "0",
      afectacion: "gravado",
    },
  ],
};
function paso(v: VersionComercial[], a: AccionComercial, t: number) {
  const r = transicion(v, a, t);
  assert.ok(r.ok);
  return r.versiones;
}
test("flujo aprobado conserva importes y no permite editar ni convertir dos veces", () => {
  const b = [crearVersion(d, 1, 0)];
  assert.equal(transicion(b, { tipo: "convertir" }, 0).ok, false);
  const e = paso(b, { tipo: "enviar" }, 0);
  assert.equal(
    transicion(e, { tipo: "aprobar", nombre: "", medio: "firma" }, 1).ok,
    false,
  );
  const a = paso(
    e,
    { tipo: "aprobar", nombre: "Cliente ficticio", medio: "firma" },
    3600000,
  );
  assert.equal(transicion(a, { tipo: "guardar", datos: d }, dia).ok, false);
  const c = paso(a, { tipo: "convertir" }, dia);
  assert.deepEqual(c[0].conversion, {
    destino: "orden de trabajo",
    total: 11800,
  });
  assert.equal(transicion(c, { tipo: "convertir" }, dia).ok, false);
  assert.equal(resumenComercial(c, dia).tasa, 100);
  assert.equal(resumenComercial(c, dia).promedioHoras, 1);
});
test("versiones inmutables, rechazo y vencimiento", () => {
  const e = paso([crearVersion(d, 1, 0)], { tipo: "enviar" }, 0);
  const mod = structuredClone(d);
  mod.lineas[0].precio = "150";
  const v = paso(e, { tipo: "renovar", datos: mod }, dia);
  mod.lineas[0].precio = "200";
  assert.equal(v[0].datos.lineas[0].precio, "118");
  assert.equal(v[1].datos.lineas[0].precio, "150");
  assert.equal(v[0].estado, "sustituida");
  const enviada = paso(v, { tipo: "enviar" }, dia);
  assert.equal(estadoEn(enviada[1], 8 * dia), "vencida");
  assert.equal(
    transicion(
      enviada,
      { tipo: "aprobar", nombre: "Cliente", medio: "firma" },
      8 * dia,
    ).ok,
    false,
  );
  assert.equal(resumenComercial(enviada, 7 * dia).porVencer, 1);
  const renovada = paso(enviada, { tipo: "renovar", datos: d }, 8 * dia);
  assert.equal(renovada[1].estado, "vencida");
  assert.equal(renovada[2].numero, 3);
  const e3 = paso(renovada, { tipo: "enviar" }, 8 * dia);
  assert.equal(
    transicion(e3, { tipo: "rechazar", motivo: "" }, 8 * dia).ok,
    false,
  );
  assert.equal(
    paso(e3, { tipo: "rechazar", motivo: "No acepta" }, 8 * dia)[2].estado,
    "rechazada",
  );
});
test("mostrador conserva total y no exige placa", () => {
  const b = [crearVersion({ ...d, origen: "mostrador", placa: "" }, 1, 0)];
  const a = paso(
    paso(b, { tipo: "enviar" }, 0),
    { tipo: "aprobar", nombre: "Cliente", medio: "correo" },
    1,
  );
  assert.equal(
    paso(a, { tipo: "convertir" }, 2)[0].conversion?.destino,
    "venta de mostrador",
  );
  assert.throws(() => crearVersion({ ...d, placa: "" }, 1, 0));
});
