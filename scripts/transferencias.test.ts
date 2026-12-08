import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";

test("transferencias: lo enviado queda en tránsito hasta que el destino lo confirma, al mismo costo", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('TR-1','Pastilla de freno','Frenos','Prueba','','UND','almacenable',true,30,60),
        ('TR-2','Filtro de aire','Filtros','Prueba','','UND','almacenable',true,12,25);
    `);
    await usar("admin");
    await db.query(
      "select public.crear_almacen_erp($1,'ALM01','Almacén central',null,null)",
      [uuid(0x801)],
    );
    await db.query(
      "select public.crear_almacen_erp($1,'SEDE2','Almacén sede norte',null,null)",
      [uuid(0x802)],
    );
    await comprar(db, uuid(0x803), [
      { producto: "TR-1", almacen: "ALM01", cantidad: "10", costo: "30" },
      { producto: "TR-2", almacen: "ALM01", cantidad: "4", costo: "12.5" },
    ]);
    const saldo = async (producto: string, almacen: string) => {
      await superusuario();
      const fila = (
        await db.query<{ cantidad: number }>(
          "select cantidad::float as cantidad from public.saldos_stock_erp where producto_id=$1 and almacen=$2",
          [producto, almacen],
        )
      ).rows[0];
      return fila?.cantidad ?? 0;
    };
    const enviar = (id: number, lineas: unknown, origen = "ALM01") =>
      db.query(
        "select public.enviar_transferencia_erp($1,$2,'SEDE2',$3::jsonb,'Reposición semanal')",
        [uuid(id), origen, JSON.stringify(lineas)],
      );

    // Validaciones y permisos.
    await usar("mecanico");
    await assert.rejects(
      enviar(0x810, [{ producto: "TR-1", cantidad: "1" }]),
      /Acceso denegado/,
    );
    await usar("vendedor");
    await assert.rejects(enviar(0x810, []), /entre una y cincuenta líneas/);
    await assert.rejects(
      enviar(0x810, [{ producto: "TR-1", cantidad: "1" }], "SEDE2"),
      /distintos/,
    );
    await assert.rejects(
      enviar(0x810, [{ producto: "TR-1", cantidad: "1" }], "TRANSITO"),
      /almacenes de origen y destino activos/,
    );
    await assert.rejects(
      enviar(0x810, [{ producto: "TR-1", cantidad: "11" }]),
      /Stock insuficiente de Pastilla de freno en Almacén central: hay 10/,
    );
    await assert.rejects(
      enviar(0x810, [
        { producto: "TR-1", cantidad: "1" },
        { producto: "TR-1", cantidad: "2" },
      ]),
      /una sola línea/,
    );

    // Envío: sale del origen y queda en tránsito, no en el destino.
    await usar("vendedor");
    await enviar(0x811, [
      { producto: "TR-1", cantidad: "4" },
      { producto: "TR-2", cantidad: "2" },
    ]);
    // Reintentar la misma solicitud no duplica el envío.
    await usar("vendedor");
    await enviar(0x811, [{ producto: "TR-1", cantidad: "4" }]);
    assert.equal(await saldo("TR-1", "ALM01"), 6);
    assert.equal(await saldo("TR-1", "TRANSITO"), 4);
    assert.equal(await saldo("TR-1", "SEDE2"), 0);
    await usar("vendedor");
    assert.equal(
      (
        await db.query(
          "select 1 from public.listar_almacenes_erp() where codigo='TRANSITO'",
        )
      ).rows.length,
      0,
    );
    // En tránsito no se puede vender ni ajustar.
    await usar("admin");
    await assert.rejects(
      db.query(
        "select public.ajustar_stock_erp($1,'TR-1','TRANSITO',-1,'Ajuste de prueba')",
        [uuid(0x812)],
      ),
      /Almacén no disponible/,
    );

    // Recepción con diferencias: exige nota y deja la diferencia como merma.
    await usar("caja");
    const recibir = (id: number, lineas: unknown, nota: string | null) =>
      db.query<{ r: string }>(
        "select public.recibir_transferencia_erp($1,$2::jsonb,$3) r",
        [uuid(id), lineas === null ? null : JSON.stringify(lineas), nota],
      );
    await assert.rejects(
      recibir(0x811, [{ producto: "TR-2", recibida: "3" }], null),
      /entre 0 y lo enviado/,
    );
    await assert.rejects(
      recibir(0x811, [{ producto: "TR-9", recibida: "1" }], null),
      /no se envió/,
    );
    await assert.rejects(
      recibir(0x811, [{ producto: "TR-2", recibida: "1" }], null),
      /Explica la diferencia/,
    );
    assert.equal(
      (
        await recibir(
          0x811,
          [{ producto: "TR-2", recibida: "1" }],
          "Llegó una caja abierta",
        )
      ).rows[0].r,
      "recibida_con_diferencias",
    );
    await usar("admin");
    await assert.rejects(
      db.query("select public.anular_transferencia_erp($1,'Error')", [
        uuid(0x811),
      ]),
      /ya se recibió/,
    );
    assert.equal(await saldo("TR-1", "SEDE2"), 4);
    assert.equal(await saldo("TR-2", "SEDE2"), 1);
    assert.equal(await saldo("TR-1", "TRANSITO"), 0);
    assert.equal(await saldo("TR-2", "TRANSITO"), 0);

    // El destino entra al costo del origen y el kardex de ambos almacenes muestra el documento.
    await usar("admin");
    const kardex = async (almacen: string, producto: string) =>
      (
        await db.query<{
          tipo_sunat: string;
          documento: string;
          costo: number;
        }>(
          `select tipo_sunat, documento, costo_unitario::float as costo
           from public.kardex_valorizado_erp($1,$2,current_date - 1,current_date)
           where fila = 'movimiento' order by orden`,
          [producto, almacen],
        )
      ).rows;
    const destino = await kardex("SEDE2", "TR-1");
    assert.equal(destino.length, 1);
    assert.equal(destino[0].tipo_sunat, "11");
    assert.equal(destino[0].costo, 30);
    assert.match(destino[0].documento, /^TR-\d+ · ALM01 → SEDE2$/);
    const origen = await kardex("ALM01", "TR-1");
    assert.deepEqual(
      origen.map((fila) => fila.tipo_sunat),
      ["02", "11"],
    );
    assert.match(origen[1].documento, /^TR-\d+/);
    await superusuario();
    assert.deepEqual(
      (
        await db.query(
          "select tipo, tipo_sunat, variacion::float as variacion from public.movimientos_stock_erp where almacen='TRANSITO' and producto_id='TR-2' order by secuencia",
        )
      ).rows,
      [
        { tipo: "transferencia", tipo_sunat: "11", variacion: 2 },
        { tipo: "transferencia", tipo_sunat: "11", variacion: -1 },
        { tipo: "merma", tipo_sunat: "13", variacion: -1 },
      ],
    );

    // Anulación antes de recibir: solo admin, con motivo, devuelve todo al origen.
    await usar("vendedor");
    await enviar(0x820, [{ producto: "TR-1", cantidad: "2" }]);
    await assert.rejects(
      db.query("select public.anular_transferencia_erp($1,'Error')", [
        uuid(0x820),
      ]),
      /Acceso denegado/,
    );
    await usar("admin");
    await assert.rejects(
      db.query("select public.anular_transferencia_erp($1,'')", [uuid(0x820)]),
      /motivo/,
    );
    await db.query(
      "select public.anular_transferencia_erp($1,'Se envió por error')",
      [uuid(0x820)],
    );
    assert.equal(await saldo("TR-1", "ALM01"), 6);
    assert.equal(await saldo("TR-1", "TRANSITO"), 0);
    await usar("caja");
    await assert.rejects(recibir(0x820, null, null), /anulada/);

    // Nada se escribe directo y el tránsito no se desactiva.
    await usar("admin");
    await assert.rejects(
      db.query("delete from public.transferencias_erp"),
      /permission denied/,
    );
    await superusuario();
    const transito = (
      await db.query<{ id: string }>(
        "select id from public.almacenes where codigo='TRANSITO'",
      )
    ).rows[0].id;
    await usar("admin");
    await assert.rejects(
      db.query("select public.cambiar_estado_almacen_erp($1,false)", [
        transito,
      ]),
      /no se puede desactivar/,
    );
    await superusuario();
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from public.auditoria where tabla='transferencias_erp'",
        )
      ).rows[0].n > 0,
      true,
    );
  } finally {
    await db.close();
  }
});
