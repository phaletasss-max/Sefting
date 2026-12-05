import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { normalizarDocumentoCliente } from "../src/lib/sistema/documentos-cliente.ts";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import { baseEvidencias, datosActa } from "./evidencias-fixture.ts";

test("registra vehículos reutilizando documentos locales y conserva fichas históricas ambiguas", async () => {
  const db = await PGlite.create();
  const vendedor = "00000000-0000-4000-8000-000000000031";
  const caja = "00000000-0000-4000-8000-000000000032";
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const file of [
      "20261201005118_solicitudes_cita.sql",
      "20261201005120_catalogo_empresa.sql",
      "20261202040628_0_sistema_acceso.sql",
      "20261202040630_0_taller.sql",
    ]) {
      await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
    }
    for (const [id, rol] of [
      [vendedor, "vendedor"],
      [caja, "caja"],
    ]) {
      await db.query("insert into auth.users(id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles(id,nombre,rol,debe_cambiar_password) values ($1,'Prueba',$2,false)",
        [id, rol],
      );
    }
    const historical = await db.query<{ id: string }>(
      "insert into public.clientes(nombre,documento) values ('Ficha histórica','D.N.I. 01.234.567') returning id",
    );
    const propietario = historical.rows[0].id;
    await db.exec(
      await readFile(
        "supabase/migrations/20261203000300_reutilizar_propietario.sql",
        "utf8",
      ),
    );

    async function as(id: string) {
      await db.exec("reset role; set role authenticated");
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
        id,
      ]);
    }
    const registrar = (
      placa: string,
      documento: string,
      nombre = "",
      cliente_id = "",
    ) =>
      db.query<{ id: string }>(
        "select public.registrar_vehiculo($1::jsonb) as id",
        [
          JSON.stringify({
            placa,
            documento,
            nombre,
            cliente_id,
            marca: "Marca",
            modelo: "Modelo",
            kilometraje: 0,
          }),
        ],
      );

    await as(vendedor);
    assert.equal(normalizarDocumentoCliente("D.N.I. 01.234.567"), "01234567");
    assert.equal(
      normalizarDocumentoCliente("RUC: 20-1234-56789"),
      "20123456789",
    );
    assert.equal(normalizarDocumentoCliente("CE 01.234.567"), null);
    await registrar("PRU001", "01234567", "Nombre alterno");
    await registrar("PRU002", "DNI: 01 234 567");
    const linked = await db.query<{ cliente_id: string }>(
      "select cliente_id from public.vehiculos order by placa",
    );
    assert.deepEqual(
      linked.rows.map(({ cliente_id }) => cliente_id),
      [propietario, propietario],
    );
    assert.deepEqual(
      (
        await db.query(
          "select nombre,documento,documento_normalizado from public.clientes",
        )
      ).rows,
      [
        {
          nombre: "Ficha histórica",
          documento: "D.N.I. 01.234.567",
          documento_normalizado: "01234567",
        },
      ],
    );
    await registrar("PRU003", "RUC: 20-1234-56789", "Empresa de prueba");
    await registrar("PRU004", "20123456789");
    assert.equal(
      (await db.query("select * from public.clientes")).rows.length,
      2,
    );
    await assert.rejects(
      registrar("PRU004", "22334455", "Alta duplicada"),
      /duplicate key/,
    );
    assert.equal(
      (await db.query("select * from public.clientes")).rows.length,
      2,
    );

    await db.exec("reset role");
    await db.exec(
      "insert into public.clientes(nombre,documento,activo) values ('Duplicado previo','01234567',true), ('Propietario inactivo','12344321',false)",
    );
    await as(vendedor);
    await assert.rejects(registrar("PRU005", "01234567"), { code: "SF001" });
    await registrar("PRU005", "", "", propietario);
    await assert.rejects(registrar("PRU006", "12344321"), { code: "SF002" });
    await assert.rejects(registrar("PRU007", "12345432"), { code: "SF003" });

    await as(caja);
    await assert.rejects(
      registrar("PRU008", "01234567"),
      /Operación no autorizada/,
    );
  } finally {
    await db.close();
  }
});

// PT-27.4: varios propietarios por vehículo.
test("el cambio de propietario conserva el historial y la flota muestra empresa y conductor", async () => {
  const { db, como, uno, cincoFotos, vehiculo } = await baseEvidencias();
  try {
    const v = await vehiculo("PRO101");
    await db.exec("reset role");
    const cliente = async (nombre: string, activo = true) =>
      (
        await db.query<{ id: string }>(
          "insert into public.clientes(nombre,activo) values ($1,$2) returning id",
          [nombre, activo],
        )
      ).rows[0].id;
    const empresa = await cliente("Transportes Ficticios SAC");
    const conductor = await cliente("Conductor Ficticio");
    const inactivo = await cliente("Cliente Inactivo", false);
    const anterior = (
      await db.query<{ cliente_id: string }>(
        "select cliente_id from public.vehiculos where id=$1",
        [v],
      )
    ).rows[0].cliente_id;

    const vinculos = async () =>
      (
        await db.query(
          `select c.nombre,p.relacion,p.principal,p.hasta is null vigente
             from public.propietarios_vehiculo p join public.clientes c on c.id=p.cliente_id
            where p.vehiculo_id=$1 order by p.registrado,p.principal desc,c.nombre`,
          [v],
        )
      ).rows;

    // Todo vehículo registrado nace con su propietario principal.
    await como("vendedor");
    assert.deepEqual(await vinculos(), [
      {
        nombre: "Cliente ficticio PRO101",
        relacion: "propietario",
        principal: true,
        vigente: true,
      },
    ]);

    // Una visita del propietario original, entregada y con mantenimiento programado.
    const visita = (await uno<string>(
      "select public.ingresar_visita_evidencia($1)::text r",
      [
        {
          vehiculo_id: v,
          kilometraje: 1200,
          ...datosActa("ingreso"),
          fotos: await cincoFotos(v),
        },
      ],
    ))!;
    const cambiar = (
      c: string,
      motivo = "Compraventa",
      desde: string | null = null,
    ) =>
      uno("select public.cambiar_propietario_vehiculo($1,$2,$3,$4)::text r", [
        v,
        c,
        desde,
        motivo,
      ]);
    await assert.rejects(cambiar(empresa), /Entrega la visita abierta/);
    await db.exec("reset role");
    await db.query("update public.visitas set estado='listo' where id=$1", [
      visita,
    ]);
    await como("vendedor");
    await uno("select public.entregar_visita_evidencia($1) r", [
      { id: visita, kilometraje: 1300, ...datosActa("salida"), fotos: [] },
    ]);
    await uno(
      "select public.programar_mantenimiento_vehiculo($1,$2,'Cambio de aceite',6300,null)::text r",
      [v, visita],
    );

    // Validaciones del cambio.
    await assert.rejects(cambiar(anterior), /ya es el propietario principal/);
    await assert.rejects(cambiar(inactivo), /Elige un cliente activo/);
    await assert.rejects(cambiar(empresa, "x"), /motivo del cambio/);
    await assert.rejects(
      cambiar(empresa, "Compraventa", "2999-01-01"),
      /no puede ser futura/,
    );
    await assert.rejects(
      cambiar(empresa, "Compraventa", "2000-01-01"),
      /anterior a la del propietario actual/,
    );
    for (const rol of ["caja", "mecanico"] as const) {
      await como(rol);
      await assert.rejects(cambiar(empresa), /Acceso denegado/);
    }

    // La empresa de flota pasa a ser la propietaria principal.
    await como("vendedor");
    await cambiar(empresa, "Venta a la flota de la empresa");
    const estado = (
      await db.query(
        `select (select cliente_id::text from public.vehiculos where id=$1) actual,
                (select cliente_id::text from public.visitas where id=$2) de_la_visita,
                (select count(*)::int from public.actas where visita_id=$2) actas,
                (select count(*)::int from public.mantenimientos where vehiculo_id=$1) mantenimientos`,
        [v, visita],
      )
    ).rows[0];
    assert.deepEqual(estado, {
      actual: empresa,
      de_la_visita: anterior,
      actas: 2,
      mantenimientos: 1,
    });

    // El conductor se vincula sin reemplazar a la empresa.
    const vincular = (c: string, relacion = "conductor") =>
      uno<string>(
        "select public.vincular_cliente_vehiculo($1,$2,$3,null)::text r",
        [v, c, relacion],
      );
    await assert.rejects(
      vincular(conductor, "propietario"),
      /conductor o encargado/,
    );
    await assert.rejects(vincular(empresa), /ya está vinculado/);
    const vinculoConductor = (await vincular(conductor))!;
    await assert.rejects(vincular(conductor), /ya está vinculado/);
    assert.deepEqual(await vinculos(), [
      {
        nombre: "Cliente ficticio PRO101",
        relacion: "propietario",
        principal: true,
        vigente: false,
      },
      {
        nombre: "Transportes Ficticios SAC",
        relacion: "propietario",
        principal: true,
        vigente: true,
      },
      {
        nombre: "Conductor Ficticio",
        relacion: "conductor",
        principal: false,
        vigente: true,
      },
    ]);
    assert.equal(
      await uno<string>(
        "select motivo_fin r from public.propietarios_vehiculo where vehiculo_id=$1 and cliente_id=$2",
        [v, anterior],
      ),
      "Venta a la flota de la empresa",
    );

    // La siguiente visita ya es de la empresa; no se puede crear a nombre del anterior.
    const nueva = await uno<string>(
      "select public.ingresar_visita_evidencia($1)::text r",
      [
        {
          vehiculo_id: v,
          kilometraje: 1400,
          ...datosActa("ingreso"),
          fotos: await cincoFotos(v),
        },
      ],
    );
    assert.equal(
      await uno<string>(
        "select cliente_id::text r from public.visitas where id=$1",
        [nueva],
      ),
      empresa,
    );
    await db.exec("reset role");
    await assert.rejects(
      db.query(
        "insert into public.visitas(vehiculo_id,cliente_id,kilometraje) values ($1,$2,1500)",
        [v, anterior],
      ),
      /propietario actual/,
    );

    // Cerrar vínculos: el principal solo se reemplaza; el conductor se cierra con motivo.
    await como("vendedor");
    const principal = await uno<string>(
      "select id::text r from public.propietarios_vehiculo where vehiculo_id=$1 and principal and hasta is null",
      [v],
    );
    const desvincular = (id: string, motivo = "Dejó la empresa") =>
      uno("select public.desvincular_cliente_vehiculo($1,$2) r", [id, motivo]);
    await assert.rejects(desvincular(principal!), /Cambiar propietario/);
    await assert.rejects(desvincular(vinculoConductor, ""), /motivo/);
    await como("caja");
    await assert.rejects(desvincular(vinculoConductor), /Acceso denegado/);
    await como("vendedor");
    await desvincular(vinculoConductor);
    await assert.rejects(desvincular(vinculoConductor), /ya cerrado/);

    // Sin escrituras directas; el mecánico no lee los vínculos; todo queda auditado.
    await assert.rejects(
      db.query(
        "update public.propietarios_vehiculo set hasta=null where id=$1",
        [vinculoConductor],
      ),
      /permission denied/,
    );
    await como("mecanico");
    assert.equal(
      await uno<number>(
        "select count(*)::int r from public.propietarios_vehiculo",
      ),
      0,
    );
    await como("admin");
    assert.ok(
      (await uno<number>(
        "select count(*)::int r from public.auditoria where tabla='propietarios_vehiculo'",
      ))! >= 4,
    );
  } finally {
    await db.close();
  }
});
