import assert from "node:assert/strict";
import { test } from "node:test";
import {
  datosAjusteStock,
  errorAjusteStock,
} from "../src/lib/sistema/kardex.ts";
import { aplicarMigraciones, baseKardex, uuid } from "./kardex-fixture.ts";

const anterior = "20261208210100_costo_promedio_saldo_negativo.sql";

test("formulario de ajuste: el motivo es obligatorio, con mensaje en español", () => {
  const base = {
    id: uuid(0xa01),
    producto: "AM-1",
    almacen: "ALM01",
    variacion: "-1",
  };
  const sinMotivo = datosAjusteStock.safeParse(base);
  assert.equal(sinMotivo.success, false);
  if (!sinMotivo.success)
    assert.equal(
      errorAjusteStock(sinMotivo.error),
      "Escribe el motivo del ajuste.",
    );
  const corto = datosAjusteStock.safeParse({ ...base, motivo: "  roto  " });
  assert.equal(corto.success, false);
  if (!corto.success)
    assert.equal(
      errorAjusteStock(corto.error),
      "Escribe el motivo del ajuste (al menos 5 caracteres).",
    );
  const largo = datosAjusteStock.safeParse({
    ...base,
    motivo: "x".repeat(241),
  });
  assert.equal(largo.success, false);
  if (!largo.success)
    assert.equal(
      errorAjusteStock(largo.error),
      "El motivo del ajuste admite hasta 240 caracteres.",
    );
  // Si falla otro campo, el mensaje sigue siendo el general.
  const variacion = datosAjusteStock.safeParse({
    ...base,
    variacion: "0",
    motivo: "Unidad dañada",
  });
  assert.equal(variacion.success, false);
  if (!variacion.success)
    assert.equal(
      errorAjusteStock(variacion.error),
      "Revisa el repuesto, el almacén y la variación.",
    );
  const valido = datosAjusteStock.safeParse({
    ...base,
    motivo: "  Unidad dañada al recibir  ",
  });
  assert.equal(valido.success, true);
  if (valido.success)
    assert.equal(valido.data.motivo, "Unidad dañada al recibir");
});

test("ajustar_stock_erp exige el motivo y lo guarda en la nota del movimiento", async () => {
  // Base hasta la migración anterior, con la función sobrante que tiene producción de una rama
  // abandonada; luego se aplica la migración del motivo.
  const { db, usar, superusuario } = await baseKardex(anterior);
  try {
    await db.exec(`
      create function public.ajustar_stock_erp(existencia uuid, delta numeric, razon text)
      returns void language sql as $$ select $$;
    `);
    await aplicarMigraciones(db, (nombre) => nombre > anterior);
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('AM-1','Filtro ficticio','Filtros','Prueba','','UND','almacenable',true,5,9);
      insert into public.existencias values ('AM-E1','AM-1','ALM01',5);
    `);

    // Solo queda la firma con motivo; la sobrante de producción no se toca.
    const firmas = await db.query<{ firma: string }>(
      `select pg_get_function_identity_arguments(p.oid) as firma from pg_proc p
       where p.proname = 'ajustar_stock_erp' and p.pronamespace = 'public'::regnamespace order by 1`,
    );
    assert.deepEqual(
      firmas.rows.map((f) => f.firma),
      [
        "existencia uuid, delta numeric, razon text",
        "p_id uuid, p_producto text, p_almacen text, p_delta numeric, p_motivo text",
      ],
    );
    const permisos = await db.query(
      `select has_function_privilege('authenticated', f, 'execute') as authenticated,
         has_function_privilege('anon', f, 'execute') as anon,
         has_function_privilege('service_role', f, 'execute') as service_role
       from (select 'public.ajustar_stock_erp(uuid,text,text,numeric,text)'::regprocedure as f) x`,
    );
    assert.deepEqual(permisos.rows, [
      { authenticated: true, anon: false, service_role: false },
    ]);

    const ajustar = (id: number, delta: number, motivo: string | null) =>
      db.query<{ id: string }>(
        `select public.ajustar_stock_erp(p_id => $1, p_producto => 'AM-1', p_almacen => 'ALM01',
           p_delta => $2, p_motivo => $3) as id`,
        [uuid(id), delta, motivo],
      );

    await usar("admin");
    // Sin motivo: la firma anterior ya no existe.
    await assert.rejects(
      db.query("select public.ajustar_stock_erp($1,'AM-1','ALM01',-1)", [
        uuid(0xa10),
      ]),
      /does not exist/,
    );
    for (const motivo of [null, "", "   ", " roto ", "x".repeat(241)])
      await assert.rejects(
        ajustar(0xa11, -1, motivo),
        /Escribe el motivo del ajuste \(de 5 a 240 caracteres\)/,
        String(motivo),
      );

    const { rows } = await ajustar(0xa12, -1, "  Unidad dañada al recibir  ");
    // Reintentar la misma solicitud devuelve el mismo movimiento.
    assert.deepEqual(
      (await ajustar(0xa12, -1, "Unidad dañada al recibir")).rows,
      rows,
    );

    // Sin permiso de ajuste, el acceso se niega antes de revisar el motivo.
    await usar("vendedor");
    await assert.rejects(ajustar(0xa13, 1, null), /Acceso denegado/);

    await superusuario();
    assert.deepEqual(
      (
        await db.query(
          "select variacion::float, tipo, nota from public.movimientos_stock_erp where id = $1",
          [rows[0].id],
        )
      ).rows,
      [{ variacion: -1, tipo: "ajuste", nota: "Unidad dañada al recibir" }],
    );
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select cantidad::float as n from public.saldos_stock_erp where producto_id = 'AM-1' and almacen = 'ALM01'",
        )
      ).rows[0].n,
      4,
    );
  } finally {
    await db.close();
  }
});
