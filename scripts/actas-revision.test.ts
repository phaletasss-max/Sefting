import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import { aprobarCalidadSql } from "./taller-fixture.ts";
import {
  actaDesdeFormulario,
  datosActaVisita,
  puntosRevision,
} from "../src/lib/sistema/actas.ts";
import { PDFDocument } from "pdf-lib";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";
import { renderActa } from "../src/lib/sistema/actas-pdf.ts";
import {
  detalleEntrega,
  referenciasEntrega,
} from "../src/lib/sistema/detalle-entrega.ts";

const ids = {
  admin: "00000000-0000-4000-8000-000000000701",
  vendedor: "00000000-0000-4000-8000-000000000702",
  caja: "00000000-0000-4000-8000-000000000703",
  mecanico: "00000000-0000-4000-8000-000000000704",
};

/** Campos de formulario con todos los puntos «bien» salvo los indicados. */
function campos(cambios: Record<string, string> = {}) {
  return {
    combustible: "1/2",
    ...Object.fromEntries(
      puntosRevision.map(([clave]) => [`revision_${clave}`, "bien"]),
    ),
    ...cambios,
  };
}

function acta(tipo: "ingreso" | "salida", cambios: Record<string, string>) {
  const resultado = actaDesdeFormulario(campos(cambios), tipo);
  assert.ok(resultado.ok, resultado.ok ? "" : resultado.error);
  return resultado.datos;
}

test("las actas guardan la revisión, quién firma y la conformidad, y se imprimen", async () => {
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

    // El formulario exige describir los daños y quién recibe en la salida.
    assert.deepEqual(
      actaDesdeFormulario(campos({ revision_aros: "falta" }), "ingreso"),
      { ok: false, error: "Describe los daños o faltantes marcados." },
    );
    assert.equal(actaDesdeFormulario(campos(), "salida").ok, false);
    assert.equal(
      actaDesdeFormulario(
        campos({
          firmante_nombre: "Rosa Díaz",
          firmante_calidad: "conductor",
          conforme: "no",
        }),
        "salida",
      ).ok,
      false,
    );

    await como("admin");
    const vehiculo = await uno<string>(
      "select public.registrar_vehiculo($1)::text as r",
      [
        {
          cliente_id: "",
          nombre: "Transportes Andinos SAC",
          documento: "20601234567",
          telefono: "959111222",
          placa: "ABC123",
          marca: "Toyota",
          modelo: "Hilux",
          kilometraje: 1000,
          anio: "2020",
          color: "Blanco",
          vin: "",
        },
      ],
    );

    // Ingreso: la base rechaza una revisión incompleta o daños sin describir.
    const ingresar = (datos: object) =>
      uno<string>("select public.ingresar_visita($1) as r", [
        {
          vehiculo_id: vehiculo,
          kilometraje: 1500,
          observaciones: "",
          ...datos,
        },
      ]);
    await assert.rejects(
      ingresar({
        combustible: "1/2",
        revision: { items: { pintura: "bien" } },
      }),
      /Revisa todos los puntos/,
    );
    const conDano = acta("ingreso", {
      danos: JSON.stringify([
        {
          zona: "izquierdo_delantero",
          tipo: "rayon",
          observacion: "Rayón de 15 cm",
        },
        {
          zona: "izquierdo_delantero",
          tipo: "abolladura",
          observacion: "Golpe leve",
        },
      ]),
      revision_pintura: "danado",
      revision_aros: "falta",
      detalle: "Rayón en la puerta trasera izquierda; falta el aro de repuesto",
      objetos: "Tarjeta de propiedad",
      llaves: "2",
      firmante_nombre: "Rosa Díaz",
      firmante_documento: "4567 8912",
      firmante_calidad: "conductor",
      combustible: "1/4",
    });
    await assert.rejects(
      ingresar({
        ...conDano,
        revision: { ...(conDano.revision as object), detalle: "" },
      }),
      /Describe los daños/,
    );
    await assert.rejects(
      ingresar({ ...conDano, combustible: "medio" }),
      /combustible inválido/,
    );
    await assert.rejects(
      ingresar({
        ...conDano,
        revision: {
          ...(conDano.revision as object),
          danos: [{ zona: "inventada", tipo: "rayon", observacion: "x" }],
        },
      }),
      /zona y un tipo/,
    );
    await assert.rejects(
      ingresar({
        ...conDano,
        revision: {
          ...(conDano.revision as object),
          danos: [{ zona: "capo", tipo: "rayon", observacion: "  " }],
        },
      }),
      /observación/,
    );
    await assert.rejects(
      ingresar({ ...conDano, kilometraje: 999 }),
      /Kilometraje inferior/,
    );
    await como("caja");
    await assert.rejects(ingresar(conDano), /no autorizada/i);
    await como("mecanico");
    await assert.rejects(ingresar(conDano), /no autorizada/i);
    await como("admin");
    // PT-20/21: al recibir no se emite el acta de ingreso, solo la recepción preliminar.
    await assert.rejects(
      ingresar(conDano),
      /se emite cuando el cliente autoriza la cotización/,
    );
    const visita = await ingresar({ combustible: "1/4" });
    assert.ok(visita);

    // Trabajo, venta y entrega con conformidad.
    await como("vendedor");
    const avanzar = (estado: string, extra: object = {}) =>
      db.query("select public.avanzar_visita($1)", [
        { id: visita, estado, ...extra },
      ]);
    await avanzar("cotizado", {
      descripcion: "Cambio de aceite",
      subtotal: "100",
    });
    const emitir = () =>
      db.query("select public.completar_acta($1,'ingreso',$2)", [
        visita,
        conDano,
      ]);
    await assert.rejects(
      emitir(),
      /se emite cuando el cliente autoriza la cotización/,
    );
    await avanzar("aprobado");
    await emitir();
    await db.exec("reset role");
    assert.equal(
      (
        await db.query<{ emitida: boolean }>(
          "select revisada_en is not null as emitida from public.actas where tipo='ingreso'",
        )
      ).rows[0].emitida,
      true,
    );
    assert.deepEqual(
      (
        await db.query(
          "select combustible, revision->'items'->>'aros' as aros, revision->>'llaves' as llaves, firmante_documento, firmante_calidad, registrada_por from public.actas where tipo='ingreso'",
        )
      ).rows[0],
      {
        combustible: "1/4",
        aros: "falta",
        llaves: "2",
        firmante_documento: "45678912",
        firmante_calidad: "conductor",
        registrada_por: ids.admin,
      },
    );

    await como("vendedor");
    await avanzar("en_proceso", {
      operador_id: ids.mecanico,
      instrucciones: "Cambiar aceite y filtro",
      garantia_dias: 30,
    });
    const venta = await uno<string>(
      "select public.crear_venta_taller($1,$2)::text as r",
      [
        visita,
        JSON.stringify([
          {
            tipo: "servicio",
            descripcion: "Cambio de aceite",
            cantidad: "1",
            precio: "80",
          },
          {
            tipo: "repuesto",
            descripcion: "Filtro de aceite",
            cantidad: "1",
            precio: "20",
          },
        ]),
      ],
    );
    // PT-23.1: la orden se termina con el control de calidad aprobado.
    await como("vendedor");
    await db.query(aprobarCalidadSql, [visita]);
    const salida = acta("salida", {
      danos: JSON.stringify([
        {
          zona: "izquierdo_delantero",
          tipo: "rayon",
          observacion: "Rayón de 15 cm",
        },
      ]),
      revision_pintura: "danado",
      revision_aros: "falta",
      detalle: "Mismo rayón del ingreso; aro de repuesto sigue faltando",
      combustible: "1/4",
      firmante_nombre: "Luis Quispe",
      firmante_documento: "",
      firmante_calidad: "representante",
      conforme: "si",
    });
    await assert.rejects(
      avanzar("entregado", { kilometraje: 1510, ...salida, conforme: false }),
      /observación del cliente/,
    );
    // Con saldo pendiente no se entrega; la caja cobra y recién se puede.
    await assert.rejects(
      avanzar("entregado", { kilometraje: 1510, ...salida }),
      /Falta cobrar S\/ 118\.00/,
    );
    const estadoEntrega = () =>
      uno<Record<string, unknown>>(
        "select public.estado_entrega_erp($1) as r",
        [visita],
      );
    assert.deepEqual(
      [(await estadoEntrega())?.saldo, (await estadoEntrega())?.habilitada],
      [118, false],
    );
    await como("caja");
    await db.query(
      "select public.registrar_cobro_taller(gen_random_uuid(),$1,118,'efectivo',null)",
      [venta],
    );
    await como("vendedor");
    assert.equal((await estadoEntrega())?.habilitada, true);
    await avanzar("entregado", { kilometraje: 1510, ...salida });

    // La impresión reúne cliente, vehículo, ambas actas y los trabajos de la venta.
    await como("caja");
    const datos = datosActaVisita.parse(
      await uno("select public.acta_visita_erp($1) as r", [visita]),
    );
    assert.equal(datos.vehiculo.placa, "ABC123");
    assert.equal(
      "danos" in datos.actas[0].revision &&
        datos.actas[0].revision.danos?.length,
      2,
    );
    assert.equal(
      "danos" in datos.actas[1].revision &&
        datos.actas[1].revision.danos?.length,
      1,
    );
    assert.deepEqual(
      datos.actas.map((a) => [
        a.tipo,
        a.firmante_calidad,
        a.conforme,
        a.registrada_por,
      ]),
      [
        ["ingreso", "conductor", null, "Perfil admin"],
        ["salida", "representante", true, "Perfil vendedor"],
      ],
    );
    assert.deepEqual(
      datos.trabajos.map((t) => [t.tipo, t.descripcion, t.cantidad]),
      [
        ["servicio", "Cambio de aceite", 1],
        ["repuesto", "Filtro de aceite", 1],
      ],
    );
    assert.equal(datos.orden?.mecanico, "Perfil mecanico");
    const copia = detalleEntrega.parse(
      await uno("select public.detalle_entrega_acta_erp($1) r", [visita]),
    );
    assert.equal(copia.venta, venta);
    assert.deepEqual(copia.lineas, datos.trabajos);
    assert.equal(referenciasEntrega(copia).lineas.length, 2);
    assert.equal(referenciasEntrega(copia).lineas[1].unidad, "UND");
    await como("mecanico");
    await assert.rejects(
      db.query("select public.detalle_entrega_acta_erp($1)", [visita]),
      /Acceso denegado/,
    );
    await db.exec("reset role");
    await assert.rejects(
      db.query("delete from privado.detalles_entrega_acta where id=$1", [
        copia.acta,
      ]),
      /inmutable/,
    );
    await como("caja");
    assert.deepEqual(
      await uno("select public.detalle_entrega_acta_erp($1) r", [visita]),
      copia,
    );
    for (const tipo of ["ingreso", "salida"] as const) {
      const pdf = Buffer.from(await renderActa(datos, tipo));
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      assert.ok(pdf.length > 2000);
    }
    const logo = await prepararLogo({}, false);
    assert.ok(logo);
    const extensa = structuredClone(datos);
    const rev = extensa.actas[0].revision;
    assert.ok("items" in rev);
    if ("items" in rev)
      rev.danos = Array.from({ length: 30 }, () => ({
        zona: "capo",
        tipo: "hueco",
        observacion: "X".repeat(300),
      }));
    for (const tipo of ["ingreso", "salida"] as const) {
      const pdf = await PDFDocument.load(await renderActa(extensa, tipo, logo));
      assert.ok(pdf.getPageCount() > 1);
      assert.ok(
        pdf
          .getPages()
          .every(
            (p) =>
              Math.abs(p.getWidth() - 595.28) < 1 &&
              Math.abs(p.getHeight() - 841.89) < 1,
          ),
      );
      const plantilla = await PDFDocument.load(
        await renderActa(
          { ...datos, actas: [], trabajos: [], orden: null, cotizacion: null },
          tipo,
          logo,
          true,
        ),
      );
      assert.ok(plantilla.getPageCount() >= 1);
    }
    await como("mecanico");
    await assert.rejects(
      db.query("select public.acta_visita_erp($1)", [visita]),
      /Acceso denegado/,
    );

    // Un acta registrada sin revisión se completa una sola vez.
    await como("vendedor");
    const visita2 = await uno<string>(
      "select public.ingresar_visita($1) as r",
      [
        {
          vehiculo_id: vehiculo,
          kilometraje: 1600,
          combustible: "lleno",
          observaciones: "",
        },
      ],
    );
    const completa = acta("ingreso", { combustible: "lleno" });
    // Sin la autorización del cliente, la recepción no se convierte en acta.
    await assert.rejects(
      db.query("select public.completar_acta($1,'ingreso',$2)", [
        visita2,
        completa,
      ]),
      /se emite cuando el cliente autoriza la cotización/,
    );
    await db.query("select public.avanzar_visita($1)", [
      {
        id: visita2,
        estado: "cotizado",
        descripcion: "Diagnóstico",
        subtotal: "50",
      },
    ]);
    await db.query("select public.avanzar_visita($1)", [
      { id: visita2, estado: "aprobado" },
    ]);
    await db.query("select public.completar_acta($1,'ingreso',$2)", [
      visita2,
      completa,
    ]);
    await assert.rejects(
      db.query("select public.completar_acta($1,'ingreso',$2)", [
        visita2,
        completa,
      ]),
      /ya tiene su revisión/,
    );
    await assert.rejects(
      db.query("select public.completar_acta($1,'salida',$2)", [
        visita2,
        completa,
      ]),
      /Acta no encontrada/,
    );

    // Retiro sin trabajo con su conformidad; la versión anterior sigue funcionando.
    await db.query("select public.retirar_sin_trabajo($1,$2,$3,$4)", [
      visita2,
      "No aceptó el presupuesto",
      1600,
      acta("salida", {
        combustible: "lleno",
        firmante_nombre: "Rosa Díaz",
        firmante_calidad: "propietario",
        conforme: "si",
      }),
    ]);
    await db.exec("reset role");
    assert.deepEqual(
      (
        await db.query(
          "select observaciones, conforme, firmante_calidad from public.actas where visita_id=$1 and tipo='salida'",
          [visita2],
        )
      ).rows[0],
      {
        observaciones: "Retiro sin trabajo: No aceptó el presupuesto",
        conforme: true,
        firmante_calidad: "propietario",
      },
    );
    await como("vendedor");
    const visita3 = await uno<string>(
      "select public.ingresar_visita($1) as r",
      [
        {
          vehiculo_id: vehiculo,
          kilometraje: 1700,
          combustible: "1/2",
          observaciones: "",
        },
      ],
    );
    await db.query(
      "select public.retirar_sin_trabajo($1,'Solo consulta',1700)",
      [visita3],
    );

    // Con el vehículo ya entregado, el acta de ingreso no se emite aunque la cotización
    // siga aprobada (se simula la entrega para aislar la condición).
    const visita5 = await uno<string>(
      "select public.ingresar_visita_ot($1)::text as r",
      [
        {
          vehiculo_id: vehiculo,
          kilometraje: 1750,
          combustible: "1/2",
          motivo_ingreso: "Revisión general",
        },
      ],
    );
    for (const estado of ["cotizado", "aprobado"])
      await db.query("select public.avanzar_visita($1)", [
        { id: visita5, estado, descripcion: "Diagnóstico", subtotal: "50" },
      ]);
    await db.exec("reset role");
    await db.query(
      "update public.visitas set estado='entregado', salida=now() where id=$1",
      [visita5],
    );
    assert.equal(
      await uno<string>(
        "select estado as r from public.cotizaciones_erp where visita_id=$1 and presupuesto_global",
        [visita5],
      ),
      "aprobada",
    );
    await como("vendedor");
    await assert.rejects(
      db.query("select public.completar_acta($1,'ingreso',$2)", [
        visita5,
        acta("ingreso", { combustible: "1/2" }),
      ]),
      /se emite cuando el cliente autoriza la cotización/,
    );

    // Una OT cancelada retira la autorización aunque la visita siga «aprobado»:
    // el acta de ingreso ya no se emite.
    const visita4 = await uno<string>(
      "select public.ingresar_visita_ot($1)::text as r",
      [
        {
          vehiculo_id: vehiculo,
          kilometraje: 1800,
          combustible: "1/2",
          motivo_ingreso: "Revisión general",
        },
      ],
    );
    for (const estado of ["cotizado", "aprobado"])
      await db.query("select public.avanzar_visita($1)", [
        { id: visita4, estado, descripcion: "Diagnóstico", subtotal: "50" },
      ]);
    await como("admin");
    await db.query(
      "select public.cancelar_ot(o.id,'Cliente desiste') from public.ordenes_trabajo o where o.visita_id=$1",
      [visita4],
    );
    assert.equal(
      await uno<string>("select estado as r from public.visitas where id=$1", [
        visita4,
      ]),
      "aprobado",
    );
    await assert.rejects(
      db.query("select public.completar_acta($1,'ingreso',$2)", [
        visita4,
        acta("ingreso", { combustible: "1/2" }),
      ]),
      /se emite cuando el cliente autoriza la cotización/,
    );

    await como("admin");
    const listado = await db.query(
      "select id,tipo,visita_id,registrada,kilometraje,conforme,vehiculo_id,cliente_id from public.actas order by registrada desc,id limit 25",
    );
    assert.ok(listado.rows.length >= 5);
    const sinConforme = await db.query(
      "select id from public.actas where tipo='salida' and conforme is null",
    );
    assert.ok(sinConforme.rows.length >= 1);
    // El diagnóstico sigue completo.
    await como("admin");
    const diagnostico = await uno<Record<string, boolean>>(
      "select public.diagnostico_erp() as r",
    );
    assert.ok(diagnostico && Object.values(diagnostico).every(Boolean));
  } finally {
    await db.close();
  }
});
