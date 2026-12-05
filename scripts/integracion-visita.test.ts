import assert from "node:assert/strict";
import { test } from "node:test";
import { contextoCotizacion } from "../src/lib/sistema/contexto-cotizacion.ts";
import { estadoFiscalVisita } from "../src/lib/sistema/estado-fiscal-visita.ts";
const id = "00000000-0000-4000-8000-000000000001";
const d = {
  visita: {
    id,
    ingreso: "2026-12-04T00:00:00Z",
    salida: null,
    estado: "ingresado",
  },
  empresa: null,
  cliente: { nombre: "Cliente ficticio", documento: null, telefono: null },
  vehiculo: {
    placa: "PRUEBA",
    marca: "Marca",
    modelo: "Modelo",
    anio: 2020,
    color: null,
    vin: null,
  },
  actas: [],
  cotizacion: null,
  orden: null,
  trabajos: [],
};
test("contexto de cotización usa la visita exacta y no permite cotizar entregada o aprobada", () => {
  assert.equal(contextoCotizacion(d, id)?.cliente, "Cliente ficticio");
  assert.equal(
    contextoCotizacion(d, id)?.vehiculo,
    "PRUEBA · Marca · Modelo · 2020",
  );
  assert.equal(
    contextoCotizacion(d, "00000000-0000-4000-8000-000000000002"),
    null,
  );
  for (const estado of ["aprobado", "en_proceso", "listo", "entregado"])
    assert.equal(
      contextoCotizacion({ ...d, visita: { ...d.visita, estado } }, id),
      null,
    );
  for (const rechazada of [true, false])
    assert.equal(
      contextoCotizacion(
        {
          ...d,
          visita: { ...d.visita, estado: "cotizado" },
          cotizacion: {
            descripcion: "Presupuesto global de prueba",
            rechazada,
            motivo_rechazo: rechazada ? "Prueba" : null,
          },
        },
        id,
      ),
      null,
    );
});
test("estado fiscal distingue pruebas, aceptación real, incertidumbre y error", () => {
  const c = {
    tipo: "factura",
    serie: "F001",
    numero: 1,
    estado: "aceptado",
    ambiente: "pruebas",
  };
  assert.equal(
    estadoFiscalVisita(null, false, null, false).estado,
    "sin_venta",
  );
  assert.equal(estadoFiscalVisita(id, false, null, false).estado, "sin_cpe");
  assert.equal(estadoFiscalVisita(id, false, null, true).estado, "error");
  const pruebas = estadoFiscalVisita(id, false, c, false);
  assert.equal(pruebas.estado, "cpe");
  assert.match(pruebas.texto, /sin validez tributaria/);
  const prod = estadoFiscalVisita(
    id,
    false,
    { ...c, ambiente: "produccion" },
    false,
  );
  assert.equal(prod.estado, "cpe");
  if (prod.estado === "cpe") assert.equal(prod.aceptadoProduccion, true);
  assert.match(
    estadoFiscalVisita(id, false, { ...c, estado: "incierto" }, false).texto,
    /consultar antes/,
  );
  assert.equal(
    estadoFiscalVisita(id, false, { ...c, ambiente: "otro" }, false).estado,
    "error",
  );
});
