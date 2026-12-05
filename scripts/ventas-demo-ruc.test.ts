import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import {
  filtrosListado,
  finDiaLima,
  rutaExportar,
} from "../src/lib/sistema/demo-ruc.ts";

const ids = {
  admin: "00000000-0000-4000-8000-000000005301",
  vendedor: "00000000-0000-4000-8000-000000005302",
  caja: "00000000-0000-4000-8000-000000005303",
  mecanico: "00000000-0000-4000-8000-000000005304",
};
const fiscal = "00000000-0000-4000-8000-000000005311";
const interna = "00000000-0000-4000-8000-000000005312";
const conNota = "00000000-0000-4000-8000-000000005313";
const pruebas = "00000000-0000-4000-8000-000000005314";

test("el listado de ventas filtra Demo (todas) y RUC (aceptadas por SUNAT en producción)", async () => {
  // Filtros de la URL.
  assert.deepEqual(filtrosListado({}), { vista: "demo", desde: "", hasta: "" });
  assert.deepEqual(
    filtrosListado({ vista: "ruc", desde: "2026-12-31", hasta: "2026-12-01" }),
    { vista: "ruc", desde: "2026-12-01", hasta: "2026-12-31" },
  );
  assert.equal(filtrosListado({ desde: "2026-13-45" }).desde, "");
  assert.equal(finDiaLima("2026-12-31"), "2027-01-01T00:00:00-05:00");
  assert.equal(
    rutaExportar("/sistema/ventas/exportar", filtrosListado({ vista: "ruc" })),
    "/sistema/ventas/exportar?vista=ruc",
  );
  assert.equal(
    rutaExportar("/sistema/ventas/exportar", filtrosListado({})),
    "/sistema/ventas/exportar",
  );

  const db = await PGlite.create();
  const como = async (rol: keyof typeof ids) => {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [ids[rol], JSON.stringify({ aal: "aal2" })],
    );
  };
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const archivo of (await readdir("supabase/migrations"))
      .filter((x) => x.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
    for (const [rol, id] of Object.entries(ids)) {
      await db.query("insert into auth.users(id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,$2,$3,false)",
        [id, `Perfil ${rol}`, rol],
      );
    }
    const a = ids.admin;
    await db.exec(`
      insert into public.ventas_taller(id,cliente,subtotal,igv,registrada,registrada_por,solicitud_mostrador) values
        ('${fiscal}','Cliente fiscal',100,18,now(),'${a}','{}'),
        ('${interna}','Cliente interno',50,9,now() - interval '40 days','${a}','{}'),
        ('${conNota}','Cliente con nota',10,1.8,now(),'${a}','{}'),
        ('${pruebas}','Cliente pruebas',10,1.8,now(),'${a}','{}');
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('produccion','F001',3),('pruebas','F001',2);
      insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por) values
        ('${fiscal}','produccion','factura','F001',1,'aceptado','Cliente SAC','20600000005','Av. Uno',current_date,'${a}'),
        ('${conNota}','produccion','factura','F001',2,'aceptado','Cliente SAC','20600000005','Av. Uno',current_date,'${a}'),
        ('${pruebas}','pruebas','factura','F001',1,'aceptado','Cliente SAC','20600000005','Av. Uno',current_date,'${a}');
      insert into public.ventas_taller_cobros(id,venta_id,importe,medio,registrado_por) values
        (gen_random_uuid(),'${fiscal}',100,'efectivo','${ids.caja}');
    `);
    // Nota de crédito aceptada en producción: la venta deja de contar como RUC.
    await db.exec(`
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('produccion','FC01',2);
      insert into public.notas_credito_erp (venta_id, cpe_id, ambiente, tipo_afectado, serie, numero,
        tipo_nota, motivo, estado, fecha_emision, creado_por)
      select '${conNota}', c.id, 'produccion', 'factura', 'FC01', 1, '01', 'Anulación de la operación',
        'aceptado', current_date, '${a}'
      from public.cpe_ventas_erp c where c.venta_id = '${conNota}';
    `);

    for (const rol of ["admin", "vendedor", "caja"] as const) {
      await como(rol);
      const demo = await db.query<{
        id: string;
        fiscal: boolean;
        saldo: string;
      }>(
        "select id, fiscal, saldo from public.ventas_demo_ruc_erp order by cliente",
      );
      assert.equal(demo.rows.length, 4, rol);
      const ruc = await db.query<{ id: string }>(
        "select id from public.ventas_demo_ruc_erp where fiscal",
      );
      assert.deepEqual(
        ruc.rows.map((r) => r.id).sort(),
        [fiscal],
        "solo comprobantes aceptados en producción (sin nota aceptada)",
      );
      assert.equal(Number(demo.rows.find((r) => r.id === fiscal)?.saldo), 18);
    }
    // El mecánico y anon no ven ventas.
    await como("mecanico");
    assert.equal(
      (await db.query("select id from public.ventas_demo_ruc_erp")).rows.length,
      0,
    );
    await db.exec("reset role; set role anon");
    await assert.rejects(
      db.query("select id from public.ventas_demo_ruc_erp"),
      /permission denied/,
    );
    // Rango de fechas (mismo cálculo que aplica la app).
    await como("admin");
    const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
    const f = filtrosListado({ desde: hoy, hasta: hoy });
    const enRango = await db.query(
      "select id from public.ventas_demo_ruc_erp where registrada >= $1 and registrada < $2",
      [`${f.desde}T00:00:00-05:00`, finDiaLima(f.hasta)],
    );
    assert.equal(enRango.rows.length, 3);
  } finally {
    await db.close();
  }
});
