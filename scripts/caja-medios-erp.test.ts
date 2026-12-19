import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp } from "./erp-prueba-fixture.ts";

// Ventas, productos, importes y operaciones ficticios.
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("Yape y Plin se cobran por separado, con operación, y el turno los suma aparte (PT-10.4)", async () => {
  const { db, usar } = await baseErp();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('MD-1','Aceite de prueba','Lubricantes','Prueba','','UND','almacenable',true,10,50);
      insert into public.existencias values ('MD-E1','MD-1','ALM01',10);
    `);
    const venta = id(7201);
    await usar("vendedor");
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      venta,
      JSON.stringify([
        { producto: "MD-1", almacen: "ALM01", cantidad: "4", precio: "50" },
      ]),
    ]);
    const cobrar = (
      n: number,
      importe: number,
      medio: string,
      ref: string | null,
    ) =>
      db.query("select public.registrar_cobro_taller($1,$2,$3,$4,$5)", [
        id(n),
        venta,
        importe,
        medio,
        ref,
      ]);

    await usar("caja");
    const turno = id(7202);
    await db.query("select public.abrir_turno_caja($1,0)", [turno]);
    await assert.rejects(
      cobrar(7210, 10, "yape", null),
      /número de operación de Yape/,
    );
    await assert.rejects(
      cobrar(7210, 10, "plin", "  "),
      /número de operación de Plin/,
    );
    await assert.rejects(
      cobrar(7210, 10, "yape", "op 1"),
      /número de operación/,
    );
    await assert.rejects(cobrar(7210, 10, "bitcoin", "X1"), /Cobro inválido/);
    await cobrar(7210, 10, "yape", "YP-1001");
    await cobrar(7210, 10, "yape", "YP-1001"); // reintento idéntico
    await assert.rejects(
      cobrar(7211, 5, "yape", "yp-1001"),
      /ya se registró en la venta NV01-/,
    );
    await cobrar(7211, 20, "plin", "YP-1001"); // otro medio, otra operación
    await cobrar(7212, 30, "efectivo", null);
    await cobrar(7213, 40, "transferencia", "TR-1");
    // Billetera sigue aceptándose (cobros anteriores y pantallas sin actualizar).
    await cobrar(7214, 1, "billetera", null);

    const resumen = await db.query(
      `select cobros_efectivo::text, cobros_otros_medios::text, cobros_yape::text, cobros_plin::text,
        cobros_transferencia::text, cobros_tarjeta::text, cobros_billetera::text, efectivo_esperado::text
       from public.resumen_turnos_caja where id=$1`,
      [turno],
    );
    assert.deepEqual(resumen.rows, [
      {
        cobros_efectivo: "30.00",
        cobros_otros_medios: "71.00",
        cobros_yape: "10.00",
        cobros_plin: "20.00",
        cobros_transferencia: "40.00",
        cobros_tarjeta: "0",
        cobros_billetera: "1.00",
        efectivo_esperado: "30.00",
      },
    ]);
    // La tabla tampoco acepta Yape sin operación aunque se salte la función.
    await db.exec("reset role");
    await assert.rejects(
      db.query(
        "insert into public.ventas_taller_cobros (id,venta_id,importe,medio,referencia,registrado_por) values ($1,$2,1,'plin',null,$3)",
        [id(7215), venta, "00000000-0000-4000-8000-000000003202"],
      ),
      /operacion_billetera/,
    );

    // La devolución de una venta cobrada con Yape y Plin conserva cada medio.
    await usar("caja");
    await db.query(
      "select public.devolver_venta_mostrador($1,'Devolución de prueba',$2::jsonb)",
      [
        venta,
        JSON.stringify({
          [id(7210)]: "DEV-1",
          [id(7211)]: "DEV-2",
          [id(7212)]: null,
          [id(7213)]: "DEV-3",
          [id(7214)]: "DEV-4",
        }),
      ],
    );
    const devueltos = await db.query(
      "select medio from public.devoluciones_mostrador_cobros order by medio",
    );
    assert.deepEqual(
      devueltos.rows.map((r) => (r as { medio: string }).medio),
      ["billetera", "efectivo", "plin", "transferencia", "yape"],
    );
  } finally {
    await db.close();
  }
});
