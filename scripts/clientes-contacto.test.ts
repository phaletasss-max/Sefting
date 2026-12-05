import assert from "node:assert/strict";
import { test } from "node:test";
import { baseEvidencias } from "./evidencias-fixture.ts";
import { contactoCliente } from "../src/lib/sistema/clientes-contacto.ts";

test("el formulario normaliza WhatsApp, correo y etiquetas", () => {
  const ok = contactoCliente({
    whatsapp: "987 654 321",
    correo: " Ana@Correo.PE ",
    direccion: "Jr. Real 123, Huancayo",
    notas_internas: "",
    etiquetas: "Frecuente, flota, frecuente",
  });
  assert.ok(ok.ok);
  assert.deepEqual(ok.datos, {
    whatsapp: "51987654321",
    correo: "ana@correo.pe",
    direccion: "Jr. Real 123, Huancayo",
    notas: "",
    etiquetas: ["frecuente", "flota"],
  });
  assert.equal(contactoCliente({ whatsapp: "12345" }).ok, false);
  assert.equal(contactoCliente({ correo: "sin-arroba" }).ok, false);
  assert.equal(
    contactoCliente({
      etiquetas: Array(11)
        .fill("x1")
        .map((x, i) => x + i)
        .join(","),
    }).ok,
    false,
  );
});

test("contacto y etiquetas del cliente se validan en la base y filtran el listado", async () => {
  const { db, como, uno, vehiculo } = await baseEvidencias();
  try {
    await vehiculo("CLI101");
    const cliente = (await uno<string>(
      "select id::text r from public.clientes where nombre='Cliente ficticio CLI101'",
    ))!;
    const guardar = (
      whatsapp: string | null,
      correo: string | null,
      etiquetas: string[],
    ) =>
      uno(
        "select public.actualizar_contacto_cliente($1,$2,$3,'Jr. Real 123',null,$4) r",
        [cliente, whatsapp, correo, etiquetas],
      );
    await como("vendedor");
    await assert.rejects(guardar("12345678", null, []), /prefijo 51/);
    await assert.rejects(guardar("51123456789", null, []), /prefijo 51/);
    await assert.rejects(guardar(null, "ana@", []), /Correo inválido/);
    await assert.rejects(guardar(null, null, ["!"]), /Etiqueta inválida/);
    await assert.rejects(
      guardar(
        null,
        null,
        Array.from({ length: 11 }, (_, i) => "tag" + i),
      ),
      /hasta 10 etiquetas/,
    );
    await guardar("987654321", "Ana@Correo.pe", [
      "Frecuente",
      "flota",
      "frecuente",
    ]);
    const fila = (
      await db.query<{ whatsapp: string; correo: string; etiquetas: string[] }>(
        "select whatsapp,correo,etiquetas from public.clientes where id=$1",
        [cliente],
      )
    ).rows[0];
    assert.deepEqual(fila, {
      whatsapp: "51987654321",
      correo: "ana@correo.pe",
      etiquetas: ["frecuente", "flota"],
    });
    // Filtro por etiqueta y etiquetas en uso.
    await como("caja");
    assert.equal(
      await uno<number>(
        "select count(*)::int r from public.clientes where etiquetas @> array['flota']",
      ),
      1,
    );
    assert.deepEqual(
      (
        await db.query(
          "select etiqueta,clientes::int from public.etiquetas_clientes()",
        )
      ).rows,
      [
        { etiqueta: "flota", clientes: 1 },
        { etiqueta: "frecuente", clientes: 1 },
      ],
    );
    // Permisos y auditoría.
    await assert.rejects(guardar(null, null, []), /Acceso denegado/);
    await como("mecanico");
    await assert.rejects(guardar(null, null, []), /Acceso denegado/);
    assert.equal(
      (await db.query("select * from public.etiquetas_clientes()")).rows.length,
      0,
    );
    await como("admin");
    assert.ok(
      (await uno<number>(
        "select count(*)::int r from public.auditoria where tabla='clientes' and despues->>'whatsapp'='51987654321'",
      ))! >= 1,
    );
  } finally {
    await db.close();
  }
});
