import assert from "node:assert/strict";
import { test } from "node:test";
import { renderActa } from "../src/lib/sistema/actas-pdf.ts";
import { renderActaCompacta } from "../src/lib/sistema/acta-compacta-pdf.ts";
import { datosActaVisita } from "../src/lib/sistema/actas.ts";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";
import { ids, prepararTaller } from "./taller-fixture.ts";

test("PT-23.2: piezas retiradas en la orden y en el acta de salida", async () => {
  const { db, como, uno, filas, ingresar, enReparacion, orden } =
    await prepararTaller();
  const registrar = (
    ot: string,
    descripcion: string,
    cantidad: string,
    lleva: boolean | null,
  ) =>
    uno<string>(
      "select public.registrar_pieza_retirada($1,$2,$3,'unidad',$4,null)::text as r",
      [ot, descripcion, cantidad, lleva],
    );
  try {
    const visita = await ingresar();
    const ot = await orden(visita);
    await enReparacion(visita);

    // El mecánico asignado registra; otro mecánico y caja no.
    await como("mecanico");
    const pastillas = await registrar(
      ot,
      "Pastillas de freno usadas",
      "4",
      true,
    );
    await como("otro");
    await assert.rejects(
      registrar(ot, "Filtro", "1", false),
      /Acceso denegado/,
    );
    await como("caja");
    await assert.rejects(
      registrar(ot, "Filtro", "1", false),
      /Acceso denegado/,
    );
    await como("vendedor");
    await assert.rejects(
      registrar(ot, "F", "1", true),
      /Revisa la descripción/,
    );
    await assert.rejects(registrar(ot, "Filtro", "0", true), /Revisa/);
    await assert.rejects(registrar(ot, "Filtro", "1", null), /Revisa/);
    const filtro = await registrar(ot, "Filtro de aceite", "1", false);
    const error = await registrar(ot, "Pieza mal registrada", "2", false);

    // Anular exige motivo y rol; nada se borra.
    await como("mecanico");
    await assert.rejects(
      db.query("select public.anular_pieza_retirada($1,'Error de registro')", [
        error,
      ]),
      /Acceso denegado/,
    );
    await como("vendedor");
    await assert.rejects(
      db.query("select public.anular_pieza_retirada($1,'x')", [error]),
      /motivo de la anulación/,
    );
    await db.query(
      "select public.anular_pieza_retirada($1,'Error de registro')",
      [error],
    );
    await assert.rejects(
      db.query("select public.anular_pieza_retirada($1,'Otra vez')", [error]),
      /ya anulada/,
    );
    assert.equal(
      await uno<number>(
        "select count(*)::int as r from public.ot_piezas_retiradas where orden_id=$1",
        [ot],
      ),
      3,
    );
    await assert.rejects(
      db.query("delete from public.ot_piezas_retiradas"),
      /permission denied/,
    );
    // La línea de tiempo registra la pieza.
    assert.ok(
      (
        await filas<{ detalle: string }>(
          "select detalle from public.ot_eventos where orden_id=$1 and tipo='nota'",
          [ot],
        )
      ).some((e) => e.detalle.startsWith("Pieza retirada: 4 unidad")),
    );

    // El acta de salida (detallada y compacta) lista las piezas vigentes.
    const vigentes = await filas<{
      descripcion: string;
      cantidad: string;
      unidad: string;
      cliente_se_lleva: boolean;
    }>(
      "select descripcion,cantidad::text,unidad,cliente_se_lleva from public.ot_piezas_retiradas where orden_id=$1 and anulada is null order by registrada",
      [ot],
    );
    assert.deepEqual(
      vigentes.map((p) => p.descripcion),
      ["Pastillas de freno usadas", "Filtro de aceite"],
    );
    assert.ok(pastillas && filtro);
    const datos = datosActaVisita.parse(
      await uno("select public.acta_visita_erp($1) as r", [visita]),
    );
    datos.actas.push({
      ...datos.actas[0],
      tipo: "salida",
      observaciones: "Entrega de prueba",
    });
    datos.piezas_retiradas = vigentes.map((p) => ({
      ...p,
      cantidad: Number(p.cantidad),
    }));
    const logo = await prepararLogo({}, false);
    const detallada = Buffer.from(await renderActa(datos, "salida", logo));
    assert.equal(detallada.subarray(0, 5).toString(), "%PDF-");
    const sinPiezas = Buffer.from(
      await renderActa({ ...datos, piezas_retiradas: [] }, "salida", logo),
    );
    assert.notEqual(detallada.length, sinPiezas.length);
    if (logo) {
      const compacta = Buffer.from(
        await renderActaCompacta(
          {
            ...datos,
            empresa: {
              ...datos.empresa,
              nombre: datos.empresa?.nombre || "Taller de prueba",
              ruc: "20000000001",
            },
          } as typeof datos,
          "salida",
          logo,
          {},
        ),
      );
      assert.equal(compacta.subarray(0, 5).toString(), "%PDF-");
    }
    // Entregado el vehículo, no se registran ni anulan piezas.
    await db.exec("reset role");
    await db.query("update public.visitas set salida=now() where id=$1", [
      visita,
    ]);
    await como("vendedor");
    await assert.rejects(
      registrar(ot, "Otra pieza", "1", true),
      /ya no admite piezas/,
    );
    await assert.rejects(
      db.query("select public.anular_pieza_retirada($1,'Error tardío')", [
        filtro,
      ]),
      /ya salió/,
    );
    assert.ok(ids.mecanico);
  } finally {
    await db.close();
  }
});
