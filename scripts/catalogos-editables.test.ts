import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import {
  actaDesdeFormulario,
  datosActaVisita,
  puntosConObservacion,
  puntosDe,
  puntosRevision,
  revisionGuardada,
} from "../src/lib/sistema/actas.ts";
import { renderActa } from "../src/lib/sistema/actas-pdf.ts";
import {
  formularioCategoria,
  formularioPunto,
  formularioServicio,
} from "../src/lib/sistema/catalogos.ts";

const ids = {
  admin: "00000000-0000-4000-8000-000000005201",
  vendedor: "00000000-0000-4000-8000-000000005202",
  caja: "00000000-0000-4000-8000-000000005203",
  mecanico: "00000000-0000-4000-8000-000000005204",
};

/** Campos del formulario del acta con todos los puntos «bien». */
function campos(extra: Record<string, string> = {}, claves: string[] = []) {
  return {
    combustible: "1/2",
    ...Object.fromEntries(
      [...puntosRevision.map(([c]) => c), ...claves].map((c) => [
        `revision_${c}`,
        "bien",
      ]),
    ),
    ...extra,
  };
}

test("catálogos: puntos del acta, servicios y categorías se editan sin programar", async () => {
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

    // Formularios.
    assert.equal(
      formularioPunto.safeParse({
        id: "",
        plantilla: "revision_acta",
        etiqueta: " Extintor ",
        orden: "200",
        activo: "si",
      }).data?.etiqueta,
      "Extintor",
    );
    assert.equal(
      formularioPunto.safeParse({
        id: "",
        plantilla: "otra",
        etiqueta: "X1",
        orden: "1",
        activo: "si",
      }).success,
      false,
    );
    assert.equal(
      formularioServicio.safeParse({ id: "s", precio: "1.234", minutos: "" })
        .success,
      false,
    );
    assert.equal(
      formularioCategoria.safeParse({ id: "", nombre: "x", activo: "si" })
        .success,
      false,
    );

    // Los 13 puntos base vienen sembrados y son fijos.
    await como("vendedor");
    const base = await db.query<{ clave: string; base: boolean }>(
      "select clave, base from public.checklist_puntos where plantilla = 'revision_acta' order by orden",
    );
    assert.deepEqual(
      base.rows.map((r) => r.clave),
      puntosRevision.map(([c]) => c),
    );
    const punto = (id: string | null, etiqueta: string, activo = true) =>
      uno<string>(
        "select public.guardar_punto_checklist_erp($1,'revision_acta',$2,200,$3)::text as r",
        [id, etiqueta, activo],
      );
    for (const rol of ["vendedor", "caja", "mecanico"] as const) {
      await como(rol);
      await assert.rejects(punto(null, "Extintor"), /Acceso denegado/);
      await assert.rejects(
        db.query("update public.checklist_puntos set etiqueta = 'x'"),
        /permission denied/,
      );
    }

    // El admin agrega un punto: las actas nuevas lo exigen y el PDF lo imprime.
    await como("admin");
    await assert.rejects(punto(null, " "), /nombre del punto/);
    await assert.rejects(punto(null, "parabrisas"), /Ya existe un punto/);
    const idPintura = await uno<string>(
      "select id::text as r from public.checklist_puntos where clave = 'pintura'",
    );
    await assert.rejects(punto(idPintura, "Pintura"), /puntos base/);
    const extintor = await punto(null, "Extintor y triángulo");
    const clave = await uno<string>(
      "select clave as r from public.checklist_puntos where id = $1",
      [extintor],
    );
    assert.equal(clave, "extintor_y_triangulo");
    assert.equal(
      await uno(
        "select count(*)::int as r from public.auditoria where tabla = 'checklist_puntos' and operacion = 'INSERT'",
      ),
      1,
    );

    const vehiculo = await uno<string>(
      "select public.registrar_vehiculo($1)::text as r",
      [
        {
          cliente_id: "",
          nombre: "Cliente Ficticio",
          documento: "12345678",
          telefono: "900000000",
          placa: "ZZZ999",
          marca: "Marca",
          modelo: "Modelo",
          kilometraje: 1000,
          anio: "2020",
          color: "Gris",
          vin: "",
        },
      ],
    );
    const ingresar = (datos: object) =>
      uno<string>("select public.ingresar_visita($1)::text as r", [
        {
          vehiculo_id: vehiculo,
          kilometraje: 1500,
          observaciones: "",
          ...datos,
        },
      ]);
    // Un formulario viejo, sin el punto nuevo, se rechaza.
    const viejo = actaDesdeFormulario(campos(), "ingreso");
    assert.ok(viejo.ok);
    await assert.rejects(
      ingresar(viejo.ok ? viejo.datos : {}),
      /Revisa todos los puntos/,
    );
    // El formulario con el punto agregado se registra.
    const adicionales = [{ clave: clave!, etiqueta: "Extintor y triángulo" }];
    assert.deepEqual(
      actaDesdeFormulario(
        campos({ revision_adicionales: JSON.stringify(adicionales) }),
        "ingreso",
      ),
      {
        ok: false,
        error:
          "Revisa el acta: marca cada punto del vehículo, el combustible y, si lo indicas, un documento válido.",
      },
    );
    const nuevo = actaDesdeFormulario(
      campos(
        {
          revision_adicionales: JSON.stringify(adicionales),
          [`revision_${clave}`]: "falta",
          detalle: "No tiene extintor",
        },
        [],
      ),
      "ingreso",
    );
    assert.ok(nuevo.ok, nuevo.ok ? "" : nuevo.error);
    // PT-20/21: se recibe el vehículo y el acta se emite tras la autorización del cliente.
    const visita = await ingresar({ combustible: "1/2" });
    for (const estado of ["cotizado", "aprobado"])
      await db.query("select public.avanzar_visita($1)", [
        { id: visita, estado, descripcion: "Diagnóstico", subtotal: "50" },
      ]);
    await db.query("select public.completar_acta($1,'ingreso',$2)", [
      visita,
      nuevo.ok ? nuevo.datos : {},
    ]);
    const guardada = revisionGuardada.parse(
      await uno(
        "select revision as r from public.actas where visita_id = $1 and tipo = 'ingreso'",
        [visita],
      ),
    );
    assert.deepEqual(guardada.adicionales, adicionales);
    assert.equal(guardada.items[clave!], "falta");
    assert.deepEqual(puntosConObservacion(guardada), [
      "Extintor y triángulo: Falta",
    ]);
    assert.equal(puntosDe(guardada).length, 14);
    const datos = datosActaVisita.parse(
      await uno("select public.acta_visita_erp($1) as r", [visita]),
    );
    const pdf = Buffer.from(await renderActa(datos, "ingreso"));
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");

    // Renombrar o desactivar no cambia lo que ya quedó en el acta.
    await punto(extintor!, "Extintor", false);
    const otraVez = actaDesdeFormulario(campos(), "ingreso");
    assert.ok(otraVez.ok);
    assert.equal(
      revisionGuardada.parse(
        await uno(
          "select revision as r from public.actas where visita_id = $1 and tipo = 'ingreso'",
          [visita],
        ),
      ).adicionales?.[0].etiqueta,
      "Extintor y triángulo",
    );
    // Con el punto inactivo, la revisión vuelve a ser la base.
    await db.exec("reset role");
    assert.equal(
      Object.keys(
        (
          await uno<{ items: object }>(
            "select privado.revision_acta($1) as r",
            [(otraVez.ok ? otraVez.datos : {}).revision],
          )
        )?.items ?? {},
      ).length,
      13,
    );

    // Servicios: precio y tiempo estándar.
    await como("admin");
    await uno(
      "select public.guardar_producto_erp($1,'servicio','Afinamiento','Mecánica','','','SERV',null,null,null,150,true) as r",
      ["prd-00000000-0000-4000-8000-000000005299"],
    );
    const servicio = (precio: number | null, minutos: number | null) =>
      uno(
        "select public.guardar_servicio_catalogo_erp('prd-00000000-0000-4000-8000-000000005299',$1,$2) as r",
        [precio, minutos],
      );
    await assert.rejects(servicio(10.123, 60), /precio/);
    await assert.rejects(servicio(10, 0), /tiempo estándar/);
    await assert.rejects(
      uno("select public.guardar_servicio_catalogo_erp('no-existe',1,1) as r"),
      /no existe/,
    );
    await servicio(180.5, 90);
    const lista = await uno<
      { nombre: string; precio: number; minutos: number }[]
    >("select public.servicios_catalogo_erp() as r");
    assert.deepEqual(
      lista?.map((s) => [s.nombre, Number(s.precio), s.minutos]),
      [["Afinamiento", 180.5, 90]],
    );
    for (const rol of ["vendedor", "caja", "mecanico"] as const) {
      await como(rol);
      await assert.rejects(servicio(1, 1), /Acceso denegado/);
    }

    // Categorías: alta, nombre único y renombrar corrige los artículos.
    const categoria = (id: string | null, nombre: string, activo = true) =>
      uno<{ id: string; productos: number }>(
        "select public.guardar_categoria_producto_erp($1,$2,$3) as r",
        [id, nombre, activo],
      );
    await assert.rejects(categoria(null, "Mecánica"), /Acceso denegado/);
    await como("admin");
    const mecanica = await categoria(null, "Mecánica");
    await assert.rejects(categoria(null, "mecánica"), /Ya existe/);
    await assert.rejects(categoria(null, "x"), /nombre de la categoría/);
    const renombrada = await categoria(mecanica!.id, "Mecánica general");
    assert.equal(renombrada?.productos, 1);
    assert.equal(
      (
        await uno<{ categoria: string }[]>(
          "select public.servicios_catalogo_erp() as r",
        )
      )?.[0].categoria,
      "Mecánica general",
    );
    const cats = await uno<{ nombre: string; productos: number }[]>(
      "select public.categorias_producto_erp() as r",
    );
    assert.deepEqual(
      cats?.map((c) => [c.nombre, c.productos]),
      [["Mecánica general", 1]],
    );
    await categoria(mecanica!.id, "Mecánica general", false);
    // Nada se borra.
    await assert.rejects(
      db.query("delete from public.categorias_producto"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("delete from public.checklist_puntos"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});
