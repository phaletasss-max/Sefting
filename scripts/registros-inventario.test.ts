import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";
import { hojasInventarioRevision, mesInventario, registrosRevision } from "../src/lib/sistema/registros-inventario.ts";
import { crearXlsx } from "../src/lib/sistema/xlsx.ts";

test("PT-07.3: periodo cerrado en Lima y no acepta meses inválidos", () => {
  const hoy = new Date("2026-12-01T02:00:00Z");
  assert.equal(mesInventario("2026-10", hoy), "2026-10-01");
  assert.equal(mesInventario("2026-11", hoy), null);
  assert.equal(mesInventario("2026-13", hoy), null);
});

test("PT-07.3: registro mensual concilia kardex y restringe costos a admin", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('REG-1','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,10,23.60)");
    await usar("admin");
    await comprar(db,uuid(0x7101),[{producto:"REG-1",almacen:"principal",cantidad:"3",costo:"10"}]);
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)",[uuid(0x7102),JSON.stringify([{producto:"REG-1",almacen:"principal",cantidad:"1",precio:"23.60"}])]);
    await superusuario();
    await db.exec("update public.movimientos_stock_erp set fecha=case when tipo='venta' then '2026-11-15 12:00-05'::timestamptz else '2026-10-15 12:00-05'::timestamptz end where producto_id='REG-1'");
    await usar("admin");
    const leer = () => db.query<{r:unknown}>("select public.registros_inventario_revision_erp('2026-11-01') r");
    const filas = registrosRevision.parse((await leer()).rows[0].r).filter(f=>f.producto==="REG-1");
    assert.deepEqual(filas.map(f=>[f.fila,f.saldo_cantidad,f.saldo_valor]),[["inicial",3,30],["movimiento",2,20],["final",2,20]]);
    const hojas=hojasInventarioRevision("2026-11",filas);
    assert.equal(hojas[1].filas[0].length,19);
    assert.equal(hojas[2].filas[0].length,27);
    assert.equal(hojas[1].filas[2][17],-1);
    assert.equal(hojas[2].filas[2][22],-10);
    assert.equal(hojas[2].filas[2][25],20);
    assert.equal(hojas[1].filas[1][1],null);
    assert.ok(crearXlsx(hojas).length>1000);
    await assert.rejects(db.query("select public.registros_inventario_revision_erp('2026-11-02')"),/mes cerrado/);
    for (const rol of ["caja","vendedor","mecanico"] as const) {
      await usar(rol);
      await assert.rejects(leer(),/Acceso denegado/);
    }
  } finally { await db.close(); }
});
