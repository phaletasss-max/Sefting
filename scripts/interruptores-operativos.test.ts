import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex } from "./kardex-fixture.ts";

test("interruptores operativos: solo admin, con motivo, dependencias e historial inmutable", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    type Estado = {
      adicionales_ot: boolean;
      devoluciones_parciales: boolean;
      devoluciones_taller: boolean;
      devoluciones_banco: boolean;
      historial: { interruptor: string; habilitado: boolean; motivo: string }[];
    };
    const cambiar = async (
      i: string,
      h: boolean,
      m = "Prueba controlada del taller",
    ) =>
      (
        await db.query<{ r: Estado }>(
          "select public.cambiar_interruptor_erp($1,$2,$3) r",
          [i, h, m],
        )
      ).rows[0].r;
    const leer = async () =>
      (await db.query<{ r: Estado }>("select public.interruptores_erp() r"))
        .rows[0].r;

    for (const rol of ["vendedor", "caja", "mecanico"] as const) {
      await usar(rol);
      await assert.rejects(leer(), /Solo administración/);
      await assert.rejects(
        cambiar("adicionales_ot", true),
        /Solo administración/,
      );
    }
    await usar("admin");
    const inicio = await leer();
    assert.deepEqual(
      [
        inicio.adicionales_ot,
        inicio.devoluciones_parciales,
        inicio.devoluciones_taller,
        inicio.devoluciones_banco,
      ],
      [false, false, false, false],
    );
    await assert.rejects(cambiar("otro", true), /Interruptor desconocido/);
    await assert.rejects(cambiar("adicionales_ot", true, "  ab "), /motivo/);
    await assert.rejects(
      cambiar("adicionales_ot", false),
      /ya está en ese estado/,
    );
    await assert.rejects(
      cambiar("devoluciones_taller", true),
      /Primero habilita las devoluciones parciales/,
    );

    assert.equal((await cambiar("adicionales_ot", true)).adicionales_ot, true);
    await cambiar("devoluciones_parciales", true);
    await cambiar("devoluciones_taller", true);
    const banco = await cambiar("devoluciones_banco", true);
    assert.deepEqual(
      [banco.devoluciones_taller, banco.devoluciones_banco],
      [true, true],
    );

    // Las funciones existentes leen el mismo interruptor.
    assert.equal(
      (
        await db.query<{ r: boolean }>(
          "select public.estado_devoluciones_parciales_erp() r",
        )
      ).rows[0].r,
      true,
    );

    // Apagar el general apaga taller y banco, y deja registro de cada uno.
    const apagado = await cambiar(
      "devoluciones_parciales",
      false,
      "Cierre de mes contable",
    );
    assert.deepEqual(
      [
        apagado.devoluciones_parciales,
        apagado.devoluciones_taller,
        apagado.devoluciones_banco,
      ],
      [false, false, false],
    );
    assert.equal(apagado.historial.length, 7);
    assert.deepEqual(
      apagado.historial
        .filter((h) => h.motivo === "Cierre de mes contable")
        .map((h) => h.interruptor)
        .sort(),
      ["devoluciones_banco", "devoluciones_parciales", "devoluciones_taller"],
    );

    await superusuario();
    await assert.rejects(
      db.exec("update privado.cambios_interruptores_erp set motivo='x'"),
      /no se modifica/,
    );
    await assert.rejects(
      db.exec("delete from privado.cambios_interruptores_erp"),
      /no se modifica/,
    );
    await usar("admin");
    await assert.rejects(
      db.query("select * from privado.cambios_interruptores_erp"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});
