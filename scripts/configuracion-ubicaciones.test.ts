import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, uuid } from "./kardex-fixture.ts";
import { prepararTaller } from "./taller-fixture.ts";
import { ubicacionFormulario } from "../src/lib/sistema/ubicaciones.ts";

test("PT-11.2: administración de sedes, permisos y almacenes activos", async () => {
  const { db, usar } = await baseKardex();
  const sede = uuid(0x1121);
  const guardar = (nombre: string, activo: boolean, id = sede) =>
    db.query("select public.guardar_sede_erp($1,$2,$3)", [id, nombre, activo]);
  try {
    await usar("vendedor");
    await assert.rejects(guardar("Sede Norte", true), /Acceso denegado/);
    await usar("admin");
    await guardar("Sede Norte", true);
    await guardar("Sede Norte", true);
    await assert.rejects(guardar("sede norte", true, uuid(0x1122)), /Ya existe/);
    await db.query("select public.crear_almacen_erp($1,'PT112','Almacén de prueba',$2,null)", [uuid(0x1123), sede]);
    await assert.rejects(guardar("Sede Norte", false), /almacenes activos/);
    await db.query("select public.editar_almacen_erp($1,'Almacén de prueba',null,null)", [uuid(0x1123)]);
    await guardar("Sede Norte", false);
    await assert.rejects(db.query("select public.editar_almacen_erp($1,'Almacén de prueba',$2,null)", [uuid(0x1123), sede]), /sede activa/);
    await guardar("Sede Norte renovada", true);
    assert.equal((await db.query<{ nombre: string }>("select nombre from public.sedes where id=$1", [sede])).rows[0].nombre, "Sede Norte renovada");
    await assert.rejects(db.query("delete from public.sedes where id=$1", [sede]), /permission denied/);
  } finally {
    await db.close();
  }
});

test("PT-11.2: una bahía ocupada no se desactiva ni cambia de capacidad", async () => {
  const { db, como, ingresar, orden } = await prepararTaller();
  const bahia = uuid(0x1124);
  const guardar = (exclusiva: boolean, activo: boolean) =>
    db.query("select public.guardar_bahia_erp($1,'Rampa de prueba',10,$2,$3)", [bahia, exclusiva, activo]);
  try {
    const ot = await orden(await ingresar());
    await como("vendedor");
    await assert.rejects(guardar(true, true), /Acceso denegado/);
    await como("admin");
    await guardar(true, true);
    await db.query("select public.ubicar_ot($1,$2,null)", [ot, bahia]);
    await assert.rejects(guardar(true, false), /Libera la bahía/);
    await assert.rejects(guardar(false, true), /Libera la bahía/);
    await db.query("select public.ubicar_ot($1,null,null)", [ot]);
    await guardar(false, false);
    await assert.rejects(db.query("select public.ubicar_ot($1,$2,null)", [ot, bahia]), /bahía activa/);
    await guardar(false, true);
    await db.query("select public.ubicar_ot($1,$2,null)", [ot, bahia]);
  } finally {
    await db.close();
  }
});

test("formulario valida límites y distingue sede de bahía", () => {
  const base = { id: uuid(0x1125), nombre: "Rampa", activo: "si" };
  assert.equal(ubicacionFormulario.safeParse({ ...base, tipo: "sede" }).success, true);
  assert.equal(ubicacionFormulario.safeParse({ ...base, tipo: "bahia", orden: "10000", exclusiva: "si" }).success, false);
  assert.equal(ubicacionFormulario.safeParse({ ...base, tipo: "bahia", orden: "10", exclusiva: "si" }).success, true);
});
