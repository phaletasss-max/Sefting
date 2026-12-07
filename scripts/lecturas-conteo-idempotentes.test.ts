import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, uuid } from "./kardex-fixture.ts";

test("la solicitud de captura es idempotente y queda vinculada al operador y a los datos", async () => {
  const { db, usar, superusuario } = await baseKardex();
  const conteo = uuid(0x9630);
  const solicitud = uuid(0x9631);
  const registrar = (id: string, cantidad = 1, sumar = true) =>
    db.query<{ r: { contado: number } }>(
      "select public.registrar_lectura_conteo_erp($1,$2,'IDEM-1',$3,$4) r",
      [id, conteo, cantidad, sumar],
    );
  try {
    await db.exec(`
      insert into public.productos
        (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('IDEM-1','Filtro de prueba','Prueba','Prueba','','UND','almacenable',true,1,2);
    `);
    await usar("admin");
    await db.query(
      "select public.abrir_conteo_erp($1,'principal','Prueba',null)",
      [conteo],
    );
    const primera = (await registrar(solicitud)).rows[0].r;
    assert.equal(Number(primera.contado), 1);
    assert.deepEqual((await registrar(solicitud)).rows[0].r, primera);
    await assert.rejects(registrar(solicitud, 2), /ya fue utilizada/);
    assert.equal(Number((await registrar(uuid(0x9632))).rows[0].r.contado), 2);

    await usar("caja");
    await assert.rejects(registrar(solicitud), /ya fue utilizada/);
    await usar("mecanico");
    await assert.rejects(registrar(uuid(0x9633)), /Acceso denegado/);
    await usar("admin");
    await assert.rejects(registrar(uuid(0x9634), 0), /Revisa la solicitud/);
    await db.query("select public.cerrar_conteo_erp($1,false)", [conteo]);
    assert.deepEqual((await registrar(solicitud)).rows[0].r, primera);
    await assert.rejects(registrar(uuid(0x9635)), /ya no está abierto/);
    await assert.rejects(
      db.query("select * from privado.lecturas_conteo_erp"),
      /permission denied/,
    );
    await superusuario();
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int n from privado.lecturas_conteo_erp where conteo_id=$1",
      [conteo],
    );
    assert.equal(rows[0].n, 2);
  } finally {
    await db.close();
  }
});
