import assert from "node:assert/strict";
import { test } from "node:test";
import {
  lecturaConteo,
  parametrosLectura,
  resultadoLectura,
} from "../src/lib/sistema/lectura-conteo.ts";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";

test("conteo físico: las diferencias se calculan contra el saldo congelado al abrir", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista,sku,codigo_barras)
      values ('CF-1','Bujía','Encendido','Prueba','','UND','almacenable',true,8,15,'BUJ-01','7750000000011'),
        ('CF-2','Aceite 20W50','Lubricantes','Prueba','','GLN','almacenable',true,40,70,null,null),
        ('CF-3','Cable de bujía','Encendido','Prueba','','UND','almacenable',true,20,35,null,null);
    `);
    await usar("admin");
    await comprar(db, uuid(0x901), [
      { producto: "CF-1", almacen: "principal", cantidad: "10", costo: "8" },
      { producto: "CF-2", almacen: "principal", cantidad: "5", costo: "40" },
    ]);
    const abrir = (id: number, almacen: string, categoria: string | null) =>
      db.query("select public.abrir_conteo_erp($1,$2,$3,'Cierre de mes')", [
        uuid(id),
        almacen,
        categoria,
      ]);
    const contar = (codigo: string, cantidad: string, sumar = false) =>
      db.query<{ r: { nombre: string; contado: number } }>(
        "select public.registrar_conteo_erp($1,$2,$3,$4) r",
        [uuid(0x910), codigo, cantidad, sumar],
      );

    await usar("mecanico");
    await assert.rejects(abrir(0x910, "principal", null), /Acceso denegado/);
    await usar("vendedor");
    await assert.rejects(abrir(0x910, "NOEXISTE", null), /almacén activo/);
    await assert.rejects(
      abrir(0x910, "principal", "Frenos"),
      /No hay repuestos activos en la categoría Frenos/,
    );
    await abrir(0x910, "principal", null);
    await abrir(0x910, "principal", null);
    await assert.rejects(abrir(0x911, "principal", null), /conteo en curso/);

    // Después de abrir se vende: el teórico no cambia.
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      uuid(0x912),
      JSON.stringify([
        { producto: "CF-1", almacen: "principal", cantidad: "2", precio: "15" },
      ]),
    ]);

    // Captura: el lector suma por código de barras, el SKU y el código interno también sirven.
    await usar("caja");
    const entrada = parametrosLectura(
      lecturaConteo.parse({
        id: uuid(0x910),
        codigo: "7750000000011",
        cantidad: "1",
        modo: "sumar",
      }),
    );
    for (let i = 0; i < 2; i++) {
      const r = await db.query<{ r: unknown }>(
        "select public.registrar_conteo_erp($1,$2,$3,$4) r",
        [
          entrada.p_conteo,
          entrada.p_codigo,
          entrada.p_cantidad,
          entrada.p_sumar,
        ],
      );
      assert.equal(resultadoLectura(null, r.rows[0].r).tipo, "confirmada");
    }
    assert.equal(
      Number((await contar("buj-01", "6", true)).rows[0].r.contado),
      8,
    );
    await contar("CF-2", "5");
    await contar("CF-2", "4");
    // Un repuesto no listado entra con su saldo del kardex al abrir (cero).
    assert.equal(
      (await contar("CF-3", "1")).rows[0].r.nombre,
      "Cable de bujía",
    );
    await assert.rejects(contar("ZZZ", "1"), /No hay un repuesto almacenable/);
    await assert.rejects(contar("CF-1", "-1"), /cero o más/);

    const diferencias = async () =>
      (
        await db.query<{
          producto_id: string;
          teorico: number;
          contado: number;
          diferencia: number;
          valor_diferencia: number | null;
        }>(
          `select producto_id, teorico::float teorico, contado::float contado,
             diferencia::float diferencia, valor_diferencia::float valor_diferencia
           from public.conteo_diferencias_erp($1) order by producto_id`,
          [uuid(0x910)],
        )
      ).rows;
    assert.deepEqual(await diferencias(), [
      {
        producto_id: "CF-1",
        teorico: 10,
        contado: 8,
        diferencia: -2,
        valor_diferencia: null,
      },
      {
        producto_id: "CF-2",
        teorico: 5,
        contado: 4,
        diferencia: -1,
        valor_diferencia: null,
      },
      {
        producto_id: "CF-3",
        teorico: 0,
        contado: 1,
        diferencia: 1,
        valor_diferencia: null,
      },
    ]);
    await usar("admin");
    assert.deepEqual(
      (await diferencias()).map((fila) => fila.valor_diferencia),
      [-16, -40, 0],
    );
    // Las líneas no exponen el costo a quien no es admin.
    await usar("vendedor");
    await assert.rejects(
      db.query("select costo_promedio from public.conteo_lineas_erp"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("update public.conteo_lineas_erp set contado = 0"),
      /permission denied/,
    );

    // Cierre y anulación.
    await usar("caja");
    await db.query("select public.cerrar_conteo_erp($1,false)", [uuid(0x910)]);
    await assert.rejects(contar("CF-1", "1"), /ya no está abierto/);
    await assert.rejects(
      db.query("select public.anular_conteo_erp($1,'Error de captura')", [
        uuid(0x910),
      ]),
      /Acceso denegado/,
    );
    await usar("admin");
    await db.query("select public.anular_conteo_erp($1,'Error de captura')", [
      uuid(0x910),
    ]);

    // Un conteo por categoría lista sus repuestos activos y exige contarlos o confirmar cero.
    await usar("vendedor");
    await abrir(0x920, "principal", "Encendido");
    await superusuario();
    assert.deepEqual(
      (
        await db.query(
          "select producto_id from public.conteo_lineas_erp where conteo_id=$1 order by 1",
          [uuid(0x920)],
        )
      ).rows,
      [{ producto_id: "CF-1" }, { producto_id: "CF-3" }],
    );
    await usar("vendedor");
    await assert.rejects(
      db.query("select public.registrar_conteo_erp($1,'CF-2',1,false)", [
        uuid(0x920),
      ]),
      /no pertenece a la categoría Encendido/,
    );
    await assert.rejects(
      db.query("select public.cerrar_conteo_erp($1,false)", [uuid(0x920)]),
      /Faltan contar 2 repuestos/,
    );
    await db.query("select public.cerrar_conteo_erp($1,true)", [uuid(0x920)]);
    await superusuario();
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from public.conteo_lineas_erp where conteo_id=$1 and contado = 0",
          [uuid(0x920)],
        )
      ).rows[0].n,
      2,
    );
    assert.ok(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from public.auditoria where tabla='conteos_erp'",
        )
      ).rows[0].n > 0,
    );
  } finally {
    await db.close();
  }
});
