import assert from "node:assert/strict";
import { test } from "node:test";
import {
  leerCatalogo,
  maximoCatalogo,
} from "../src/lib/sistema/catalogo-completo.ts";

const servicio = (n: number, total: number) => ({
  id: `s-${n}`,
  nombre: `Servicio ${n}`,
  categoria: "Taller",
  marca: "",
  descripcion: "",
  unidad: "SERV",
  tipo: "servicio",
  activo: true,
  costo: null,
  precio_minorista: 50,
  sku: null,
  codigo_barras: null,
  total,
});
type Cliente = Parameters<typeof leerCatalogo>[0];

/** Responde como `listar_productos_erp`, por lotes. */
function cliente(total: number, falla = false) {
  const pedidos: number[] = [];
  const rpc = async (
    _nombre: string,
    p: { p_desde: number; p_limite: number },
  ) => {
    pedidos.push(p.p_desde);
    if (falla) return { data: null, error: { code: "42501" } };
    const cuantos = Math.max(0, Math.min(p.p_limite, total - p.p_desde));
    return {
      data: Array.from({ length: cuantos }, (_, i) =>
        servicio(p.p_desde + i, total),
      ),
      error: null,
    };
  };
  return { client: { rpc } as unknown as Cliente, pedidos };
}

test("PT-38.1: la tabla recibe todos los servicios, no solo la primera página", async () => {
  const { client, pedidos } = cliente(230);
  const r = await leerCatalogo(client, "servicio", "");
  assert.ok("filas" in r);
  assert.equal(r.filas.length, 230);
  assert.deepEqual(pedidos, [0, 100, 200]);
});

test("PT-38.1: vacío, error y exceso no se confunden", async () => {
  assert.deepEqual(await leerCatalogo(cliente(0).client, "servicio", ""), {
    filas: [],
  });
  assert.deepEqual(
    await leerCatalogo(cliente(5, true).client, "servicio", ""),
    { error: "consulta" },
  );
  assert.deepEqual(
    await leerCatalogo(cliente(maximoCatalogo + 1).client, "servicio", ""),
    { error: "maximo" },
  );
  // Pedir servicios y recibir repuestos es una respuesta incoherente.
  assert.deepEqual(await leerCatalogo(cliente(5).client, "almacenable", ""), {
    error: "cambio",
  });
});
