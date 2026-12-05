import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";
import { leerTopesRegimen } from "../src/lib/sistema/topes-regimen.ts";

// UIT y topes de EJEMPLO, solo para la prueba: no son los valores reales.

type Topes = {
  regimen: string | null;
  ingresos_anio: string;
  topes: {
    clave: string;
    tope: string;
    acumulado: string;
    porcentaje: string;
    nivel: string;
  }[];
  pendientes_confirmar: number;
};

test("los topes del régimen avisan al 80 % y alertan al 100 %", async () => {
  const { db, usar } = await baseErp();
  const admin = usuariosPrueba.admin;
  const topes = async (vista = "demo") =>
    (
      await db.query<{ t: Topes }>("select public.topes_regimen_erp($1) as t", [
        vista,
      ])
    ).rows[0].t;
  const guardar = async (
    clave: string,
    valor: string,
    regimen: string | null,
    unidad = "soles",
  ) =>
    (
      await db.query<{ id: string }>(
        "select public.guardar_parametro_tributario(extract(year from now() at time zone 'America/Lima')::int,$1,$2,$3::numeric,$4,'Fuente ficticia de prueba',(now() at time zone 'America/Lima')::date) as id",
        [regimen, clave, valor, unidad],
      )
    ).rows[0].id;
  const confirmar = (id: string) =>
    db.query(
      "select public.confirmar_parametro_tributario($1,'Contador Ficticio')",
      [id],
    );
  try {
    await db.exec(`
      insert into public.ventas_taller(id,cliente,subtotal,igv,registrada,registrada_por,solicitud_mostrador) values
        (gen_random_uuid(),'Venta del año',8000,1440,now() - interval '1 minute','${admin}','[]'),
        (gen_random_uuid(),'Venta del año',500,90,now() - interval '2 minutes','${admin}','[]'),
        (gen_random_uuid(),'Año anterior',9000,0,now() - interval '1 year 1 day','${admin}','[]');
      insert into public.proveedores_erp(id,nombre,creado_por)
        values ('00000000-0000-4000-8000-0000000032b1','Proveedor Ficticio','${admin}');
      insert into public.compras_erp(id,proveedor_id,proveedor_nombre,total,creada_por,recibida_en,recibida_por) values
        (gen_random_uuid(),'00000000-0000-4000-8000-0000000032b1','Proveedor Ficticio',600,'${admin}',now(),'${admin}');
    `);

    await usar("vendedor");
    await assert.rejects(topes(), /Acceso denegado/);
    await usar("caja");
    await assert.rejects(topes("todo"), /Vista inválida/);
    const sinRegimen = await topes();
    assert.equal(sinRegimen.regimen, null);
    assert.deepEqual(sinRegimen.topes, []);
    assert.equal(Number(sinRegimen.ingresos_anio), 8500);

    await usar("admin");
    await db.query(
      "select public.cambiar_regimen_tributario('RMT', date '2025-01-01', 'Indicación del contador', true)",
    );
    const uit = await guardar("uit", "1000", null);
    const ingresos = await guardar("tope_ingresos_anio", "10", "RMT", "uit");
    const compras = await guardar("tope_compras_mes", "500", "RMT");
    await guardar("tope_ingresos_anio", "1", "RER", "uit");

    // Sin confirmar, los topes no se usan y se cuentan como pendientes.
    let r = await topes();
    assert.deepEqual(r.topes, []);
    assert.equal(r.pendientes_confirmar, 3);

    await confirmar(uit);
    await confirmar(ingresos);
    await confirmar(compras);
    r = await topes();
    assert.equal(r.pendientes_confirmar, 0);
    const porClave = Object.fromEntries(r.topes.map((t) => [t.clave, t]));
    assert.equal(Number(porClave.tope_ingresos_anio.tope), 10000);
    assert.equal(Number(porClave.tope_ingresos_anio.porcentaje), 85);
    assert.equal(porClave.tope_ingresos_anio.nivel, "aviso");
    assert.equal(porClave.tope_compras_mes.nivel, "alerta");
    assert.equal(r.topes.length, 2);

    // La vista RUC solo cuenta ventas con comprobante aceptado.
    const ruc = await topes("ruc");
    assert.equal(
      ruc.topes.find((t) => t.clave === "tope_ingresos_anio")?.nivel,
      "normal",
    );

    // La interfaz lee la misma respuesta.
    const leido = leerTopesRegimen(r);
    assert.ok(leido);
    assert.equal(leido.topes[0].nivel, "aviso");
    assert.equal(leerTopesRegimen({ otro: 1 }), null);
  } finally {
    await db.close();
  }
});
