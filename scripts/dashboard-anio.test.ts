import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import {
  hojasDashboard,
  resumenDashboard,
} from "../src/lib/sistema/dashboard.ts";
import { crearXlsx } from "../src/lib/sistema/xlsx.ts";

type Dashboard = {
  anio: number;
  anio_en_curso: boolean;
  anios: number[];
  ventas_anio: string;
  ventas_anio_anterior: string;
  ventas_fiscales_anio: string;
  ventas_cantidad_anio: number;
  doce_meses: { mes: string; ventas: string }[];
};

test("el dashboard elige el año, compara con el anterior y no descuenta dos veces", async () => {
  const db = await PGlite.create();
  const admin = "00000000-0000-4000-8000-000000000601";
  const vendedor = "00000000-0000-4000-8000-000000000602";
  const [a, b, c, d, e] = [1, 2, 3, 4, 5].map(
    (n) => `00000000-0000-4000-8000-00000000a10${n}`,
  );
  const autenticar = async (id: string) => {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [id, JSON.stringify({ aal: "aal2" })],
    );
  };
  const dashboard = async (vista: string, anio?: number) =>
    (
      await db.query<{ d: Dashboard }>(
        anio === undefined
          ? "select public.dashboard_erp($1) as d"
          : "select public.dashboard_erp($1,$2) as d",
        anio === undefined ? [vista] : [vista, anio],
      )
    ).rows[0].d;

  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const archivo of (await readdir("supabase/migrations"))
      .filter((x) => x.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
    for (const [id, rol] of [
      [admin, "admin"],
      [vendedor, "vendedor"],
    ]) {
      await db.query("insert into auth.users(id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,$2,$3,false)",
        [id, rol, rol],
      );
    }
    const actual = (
      await db.query<{ y: number }>(
        "select extract(year from now() at time zone 'America/Lima')::int as y",
      )
    ).rows[0].y;
    // Fechas dentro del año en curso y en el mismo periodo del año anterior.
    await db.exec(`
      insert into public.ventas_taller(id,cliente,subtotal,igv,registrada,registrada_por,solicitud_mostrador) values
        ('${a}','Interna',100,0,now() - interval '1 minute','${admin}','[]'),
        ('${b}','Año anterior',50,0,now() - interval '1 year 1 day','${admin}','[]'),
        ('${c}','Devuelta',30,0,now() - interval '2 minutes','${admin}','[]'),
        ('${d}','Fiscal',200,0,now() - interval '3 minutes','${admin}','[]'),
        ('${e}','Con nota',80,0,now() - interval '4 minutes','${admin}','[]');
      update public.ventas_taller set anulada = now(), anulada_por = '${admin}', motivo_anulacion = 'Devolución'
        where id = '${c}';
      insert into public.devoluciones_mostrador(venta_id,motivo,importe,registrada,registrada_por)
        values ('${c}','Devolución',30,now(),'${admin}');
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('produccion','F001',3),('produccion','FC01',2);
      insert into public.cpe_ventas_erp(id,venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por) values
        ('00000000-0000-4000-8000-00000000b101','${d}','produccion','factura','F001',1,'aceptado','Fiscal SAC','20999999990','Calle 1',current_date,'${admin}'),
        ('00000000-0000-4000-8000-00000000b102','${e}','produccion','factura','F001',2,'aceptado','Nota SAC','20999999990','Calle 1',current_date,'${admin}');
      insert into public.notas_credito_erp(venta_id,cpe_id,ambiente,tipo_afectado,serie,numero,tipo_nota,motivo,estado,fecha_emision,creado_por)
        values ('${e}','00000000-0000-4000-8000-00000000b102','produccion','factura','FC01',1,'01','Anulación','aceptado',current_date,'${admin}');
    `);

    await autenticar(vendedor);
    await assert.rejects(dashboard("demo", actual), /Acceso denegado/);
    await autenticar(admin);
    await assert.rejects(dashboard("demo", actual + 1), /año inválido/);

    const demo = await dashboard("demo", actual);
    assert.equal(demo.anio_en_curso, true);
    assert.equal(Number(demo.ventas_anio), 380);
    assert.equal(demo.ventas_cantidad_anio, 3);
    assert.equal(Number(demo.ventas_anio_anterior), 50);
    assert.equal(Number(demo.ventas_fiscales_anio), 200);
    assert.deepEqual(demo.anios, [actual, actual - 1]);
    assert.equal(demo.doce_meses.length, 12);
    const sinHora = (datos: Dashboard & { generado?: string }) => {
      const copia = { ...datos };
      delete copia.generado;
      return copia;
    };
    assert.deepEqual(sinHora(await dashboard("demo")), sinHora(demo));

    // La interfaz y la exportación leen la respuesta con el mismo esquema.
    const leido = resumenDashboard.parse(demo);
    const hojas = hojasDashboard(leido);
    assert.deepEqual(
      hojas.map((h) => h.nombre),
      ["Resumen", "Últimos 12 meses", "Más vendidos", "Comprobantes SUNAT"],
    );
    assert.deepEqual(hojas[0].filas[2], ["Ventas (S/)", 380, 50]);
    assert.equal(hojas[1].filas.length, 13);
    const libro = Buffer.from(crearXlsx(hojas));
    assert.equal(libro.readUInt32LE(0), 0x04034b50);
    assert.ok(libro.includes("xl/worksheets/sheet4.xml"));
    assert.ok(libro.includes("Comprobantes SUNAT"));

    const ruc = await dashboard("ruc", actual);
    assert.equal(Number(ruc.ventas_anio), 200);

    const anterior = await dashboard("demo", actual - 1);
    assert.equal(anterior.anio_en_curso, false);
    assert.equal(Number(anterior.ventas_anio), 50);
    assert.equal(anterior.doce_meses[0].mes, `${actual - 1}-01`);
    assert.equal(
      hojasDashboard(resumenDashboard.parse(anterior))[1].nombre,
      `Meses ${actual - 1}`,
    );
    assert.equal(anterior.doce_meses[11].mes, `${actual - 1}-12`);
    assert.equal(
      anterior.doce_meses.reduce((s, m) => s + Number(m.ventas), 0),
      50,
    );
  } finally {
    await db.close();
  }
});
