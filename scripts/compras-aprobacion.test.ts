import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp } from "./erp-prueba-fixture.ts";

// Proveedor, productos y tope ficticios.

test("una orden sobre el tope queda por aprobar hasta que el admin la aprueba", async () => {
  const { db, usar } = await baseErp();
  const proveedor = "00000000-0000-4000-8000-000000003301";
  const [chica, grande] = [
    "00000000-0000-4000-8000-000000003302",
    "00000000-0000-4000-8000-000000003303",
  ];
  const linea = (cantidad: string, costo: string) => [
    { producto: "P-01", almacen: "central", cantidad, costo },
  ];
  const estado = async (id: string) => {
    await db.exec("reset role");
    return (
      await db.query<{ aprobacion: string; aprobacion_automatica: boolean }>(
        "select aprobacion, aprobacion_automatica from public.compras_erp where id = $1",
        [id],
      )
    ).rows[0];
  };
  const enviar = async (id: string) =>
    (
      await db.query<{ e: string }>(
        "select public.enviar_compra_aprobacion($1) as e",
        [id],
      )
    ).rows[0].e;
  const recibir = (id: string) =>
    db.query("select public.recibir_compra_erp($1::uuid,$2,null)", [
      id,
      `F001-${id.slice(-4)}`,
    ]);
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista)
      values ('P-01','Filtro ficticio','Categoría','Prueba','','UND','almacenable',true,10);
      insert into public.existencias values ('ST-1','P-01','central',0);
    `);
    await usar("admin");
    await db.query(
      "select public.crear_proveedor_erp($1,'Proveedor Ficticio','20000000099',null)",
      [proveedor],
    );
    await db.query("select public.crear_compra_erp($1,$2,$3)", [
      chica,
      proveedor,
      JSON.stringify(linea("2", "10")),
    ]);
    await db.query("select public.crear_compra_erp($1,$2,$3)", [
      grande,
      proveedor,
      JSON.stringify(linea("60", "10")),
    ]);
    assert.equal((await estado(chica)).aprobacion, "borrador");

    await usar("admin");
    await assert.rejects(recibir(chica), /aprobada antes de recibirla/);
    // Sin tope configurado, toda orden pasa por aprobación.
    assert.equal(await enviar(chica), "por_aprobar");

    await usar("vendedor");
    await assert.rejects(
      db.query("select public.guardar_tope_aprobacion_compra(100,'Tope')"),
      /Acceso denegado/,
    );
    await usar("admin");
    await assert.rejects(
      db.query(
        "select public.guardar_tope_aprobacion_compra(-1,'Tope de prueba')",
      ),
      /monto en soles/,
    );
    await assert.rejects(
      db.query("select public.guardar_tope_aprobacion_compra(100,'x')"),
      /motivo/,
    );
    await db.query(
      "select public.guardar_tope_aprobacion_compra(100,'Tope de prueba')",
    );

    // Bajo el tope se aprueba sola al enviarla (tras devolverla a borrador).
    await assert.rejects(
      db.query("select public.devolver_compra_borrador($1,'x')", [chica]),
      /motivo/,
    );
    await db.query(
      "select public.devolver_compra_borrador($1,'Aplicar el tope nuevo')",
      [chica],
    );
    assert.equal(await enviar(chica), "aprobada");
    assert.equal((await estado(chica)).aprobacion_automatica, true);

    // Sobre el tope queda por aprobar; un vendedor no la aprueba.
    await usar("admin");
    assert.equal(await enviar(grande), "por_aprobar");
    assert.equal(await enviar(grande), "por_aprobar");
    await assert.rejects(recibir(grande), /aprobada antes de recibirla/);
    await usar("vendedor");
    await assert.rejects(
      db.query("select public.aprobar_compra_erp($1)", [grande]),
      /Solo un administrador aprueba órdenes sobre el tope/,
    );
    await usar("caja");
    await assert.rejects(
      db.query("select public.aprobar_compra_erp($1)", [chica]),
      /Acceso denegado/,
    );

    // Por aprobar no se corrige; se devuelve a borrador.
    await usar("admin");
    await assert.rejects(
      db.query("select public.editar_compra_erp($1,$2)", [
        grande,
        JSON.stringify(linea("50", "10")),
      ]),
      /devuélvela a borrador/,
    );
    await db.query("select public.aprobar_compra_erp($1)", [grande]);
    await db.query("select public.aprobar_compra_erp($1)", [grande]);
    assert.equal((await estado(grande)).aprobacion, "aprobada");
    assert.equal((await estado(grande)).aprobacion_automatica, false);

    await usar("admin");
    await recibir(grande);
    await recibir(chica);
    await assert.rejects(
      db.query("select public.devolver_compra_borrador($1,'Corrección')", [
        grande,
      ]),
      /recibida o anulada/,
    );
    await db.exec("reset role");
    const auditoria = await db.query(
      "select 1 from public.auditoria where tabla = 'tope_aprobacion_compras'",
    );
    assert.equal(auditoria.rows.length, 1);
    await usar("admin");
    await assert.rejects(
      db.query("delete from public.tope_aprobacion_compras"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});
