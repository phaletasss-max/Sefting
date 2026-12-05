import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import {
  conSeriesConfiguradas,
  datosParametros,
  formularioParametros,
  formularioSerie,
  vigenciaCotizacion,
} from "../src/lib/sistema/parametros.ts";
import { leerConfigCpe } from "../src/lib/sistema/cpe/config.ts";

const ids = {
  admin: "00000000-0000-4000-8000-000000005101",
  vendedor: "00000000-0000-4000-8000-000000005102",
  caja: "00000000-0000-4000-8000-000000005103",
  mecanico: "00000000-0000-4000-8000-000000005104",
};

const base = {
  vigencia_cotizacion_dias: "15",
  descuento_maximo_porcentaje: "10",
  medios_pago: ["efectivo", "transferencia"],
  serie_factura: "f002",
  serie_boleta: "",
  serie_nc_factura: "",
  serie_nc_boleta: "",
};

test("series y parámetros: solo admin los cambia y las cotizaciones nuevas usan la vigencia", async () => {
  const db = await PGlite.create();
  const como = async (rol: keyof typeof ids) => {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [ids[rol], JSON.stringify({ aal: "aal2" })],
    );
  };
  const uno = async <T>(sql: string, valores: unknown[] = []) =>
    (await db.query<{ r: T }>(sql, valores)).rows[0]?.r;
  // Cliente mínimo con la forma de supabase-js para probar las ayudas de la app.
  const cliente = {
    rpc: async (fn: string) => {
      try {
        return { data: await uno(`select public.${fn}() as r`), error: null };
      } catch (error) {
        return { data: null, error };
      }
    },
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

    // Formulario.
    const f = formularioParametros.safeParse(base);
    assert.ok(f.success);
    assert.equal(f.data.serie_factura, "F002");
    for (const [cambio, error] of [
      [{ vigencia_cotizacion_dias: "0" }, /vigencia/],
      [{ descuento_maximo_porcentaje: "120" }, /descuento/],
      [{ medios_pago: [] }, /forma de pago/],
      [{ serie_factura: "B001" }, /facturas/],
      [{ serie_factura: "F001", serie_nc_factura: "F001" }, /distinta/],
    ] as const) {
      const r = formularioParametros.safeParse({ ...base, ...cambio });
      assert.match(r.success ? "" : r.error.issues[0].message, error);
    }
    assert.equal(
      formularioSerie.safeParse({
        ambiente: "produccion",
        serie: "x1",
        siguiente: "1",
      }).success,
      false,
    );

    // Valores por defecto: 7 días y todas las formas de pago; cualquier rol los lee.
    for (const rol of ["vendedor", "caja", "mecanico"] as const) {
      await como(rol);
      const p = datosParametros.parse(
        await uno("select public.parametros_erp() as r"),
      );
      assert.equal(p.vigencia_cotizacion_dias, 7);
      assert.equal(p.medios_pago.length, 4);
      assert.equal(p.series, null, "las series solo las ve el admin");
      assert.equal(p.correlativos, null);
    }
    await como("vendedor");
    assert.equal(await vigenciaCotizacion(cliente), 7);

    // Permisos: ningún otro rol cambia parámetros, método ni series.
    for (const rol of ["vendedor", "caja", "mecanico"] as const) {
      await como(rol);
      await assert.rejects(
        uno("select public.actualizar_parametros_erp($1) as r", [f.data]),
        /Acceso denegado/,
      );
      await assert.rejects(
        uno("select public.fijar_metodo_costeo_erp('promedio_ponderado') as r"),
        /Acceso denegado/,
      );
      await assert.rejects(
        uno(
          "select public.registrar_serie_cpe_erp('produccion','F001',10) as r",
        ),
        /Acceso denegado/,
      );
      await assert.rejects(
        db.query(
          "update public.parametros_erp set vigencia_cotizacion_dias = 1",
        ),
        /permission denied/,
      );
    }
    await db.exec("reset role; set role anon");
    await assert.rejects(
      uno("select public.parametros_erp() as r"),
      /permission denied/,
    );

    // Validaciones en la base.
    await como("admin");
    const guardar = (cambios: object) =>
      uno("select public.actualizar_parametros_erp($1) as r", [
        { ...f.data, ...cambios },
      ]);
    await assert.rejects(
      guardar({ vigencia_cotizacion_dias: "400" }),
      /vigencia/,
    );
    await assert.rejects(
      guardar({ descuento_maximo_porcentaje: "101" }),
      /descuento va de 0 a 100 %/,
    );
    await assert.rejects(guardar({ medios_pago: [] }), /forma de pago/);
    await assert.rejects(guardar({ medios_pago: ["cheque"] }), /desconocida/);
    await assert.rejects(guardar({ serie_boleta: "F001" }), /boletas/);
    await assert.rejects(
      guardar({ serie_boleta: "B001", serie_nc_boleta: "b001" }),
      /distinta/,
    );

    // Caso feliz: guarda, audita y la app propone la nueva vigencia.
    const p = datosParametros.parse(await guardar({}));
    assert.equal(p.vigencia_cotizacion_dias, 15);
    assert.equal(p.descuento_maximo_porcentaje, 10);
    assert.deepEqual(p.medios_pago, ["efectivo", "transferencia"]);
    assert.equal(p.series?.factura, "F002");
    assert.equal(p.series?.boleta, null);
    assert.equal(
      await uno(
        "select count(*)::int as r from public.auditoria where tabla = 'parametros_erp' and operacion = 'UPDATE'",
      ),
      1,
    );
    await db.exec("reset role");
    assert.equal(
      await uno("select privado.medio_pago_activo('tarjeta') as r"),
      false,
    );
    assert.equal(
      await uno("select privado.vigencia_cotizacion_dias() as r"),
      15,
    );
    await como("vendedor");
    assert.equal(await vigenciaCotizacion(cliente), 15);
    // Sin tope: se guarda vacío.
    await como("admin");
    assert.equal(
      datosParametros.parse(await guardar({ descuento_maximo_porcentaje: "" }))
        .descuento_maximo_porcentaje,
      null,
    );

    // Las series guardadas reemplazan a las variables de entorno en la emisión.
    const entorno = leerConfigCpe({
      CPE_PROVEEDOR: "simulado",
      CPE_ESTABLECIMIENTO: "0000",
      SUPABASE_SERVICE_ROLE_KEY: "x",
    });
    assert.ok(entorno.listo);
    const mezcla = conSeriesConfiguradas(entorno, p);
    assert.ok(mezcla.listo);
    assert.deepEqual(mezcla.config.series, { factura: "F002", boleta: "B001" });
    assert.deepEqual(mezcla.config.seriesNota, {
      factura: "FC01",
      boleta: "BC01",
    });
    assert.equal(conSeriesConfiguradas(entorno, null), entorno);
    // Una mezcla inválida (nota igual al comprobante) no se usa.
    assert.equal(
      conSeriesConfiguradas(entorno, {
        series: {
          factura: "FC01",
          boleta: null,
          nc_factura: null,
          nc_boleta: null,
        },
      }),
      entorno,
    );

    // Método de costeo: se fija una vez.
    await assert.rejects(
      uno("select public.fijar_metodo_costeo_erp('peps') as r"),
      /Método de costeo inválido/,
    );
    const fijado = datosParametros.parse(
      await uno(
        "select public.fijar_metodo_costeo_erp('promedio_ponderado') as r",
      ),
    );
    assert.equal(fijado.metodo_costeo, "promedio_ponderado");
    assert.ok(fijado.metodo_costeo_fijado);
    await assert.rejects(
      uno("select public.fijar_metodo_costeo_erp('promedio_ponderado') as r"),
      /ya está fijado/,
    );

    // Series: se registran con su primer número y el correlativo nunca retrocede.
    await assert.rejects(
      uno("select public.registrar_serie_cpe_erp('demo','F001',1) as r"),
      /ambiente/,
    );
    await assert.rejects(
      uno("select public.registrar_serie_cpe_erp('produccion','X001',1) as r"),
      /empieza con F/,
    );
    await assert.rejects(
      uno("select public.registrar_serie_cpe_erp('produccion','F001',0) as r"),
      /siguiente número/,
    );
    await uno(
      "select public.registrar_serie_cpe_erp('produccion','f002',351) as r",
    );
    await uno(
      "select public.registrar_serie_cpe_erp('produccion','F002',400) as r",
    );
    await assert.rejects(
      uno("select public.registrar_serie_cpe_erp('produccion','F002',10) as r"),
      /no se puede retroceder/,
    );
    const conSeries = datosParametros.parse(
      await uno("select public.parametros_erp() as r"),
    );
    assert.deepEqual(conSeries.correlativos, [
      { ambiente: "produccion", serie: "F002", siguiente: 400, emitidos: 0 },
    ]);
    assert.deepEqual(
      (
        await db.query<{ operacion: string }>(
          "select operacion from public.auditoria where tabla = 'series_cpe_erp' order by fecha, operacion",
        )
      ).rows.map((r) => r.operacion),
      ["INSERT", "UPDATE"],
    );
    // Nada se borra.
    await assert.rejects(
      db.query("delete from public.parametros_erp"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});
