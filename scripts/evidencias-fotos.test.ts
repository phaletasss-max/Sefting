import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import sharp from "sharp";
import { baseEvidencias, datosActa } from "./evidencias-fixture.ts";
import {
  avisoFotosFaltantes,
  fotosDesdeFormulario,
  rutaFoto,
  validarFotoLocal,
  maxFotoBytes,
} from "../src/lib/sistema/evidencias.ts";
import { procesarFoto } from "../src/lib/sistema/evidencias-servidor.ts";

test("el servidor rechaza lo que no es imagen y reduce las fotos a 1600 px sin metadatos", async () => {
  const texto = new TextEncoder().encode("esto no es una imagen ".repeat(50));
  assert.deepEqual(await procesarFoto(texto, "image/jpeg"), {
    ok: false,
    error: "El archivo no es una imagen JPG, PNG o WebP.",
  });
  assert.equal((await procesarFoto(texto, "image/svg+xml")).ok, false);
  assert.equal(
    (await procesarFoto(new Uint8Array(maxFotoBytes + 1), "image/png")).ok,
    false,
  );
  const pequena = await sharp({
    create: { width: 50, height: 50, channels: 3, background: "#888" },
  })
    .png()
    .toBuffer();
  assert.equal((await procesarFoto(pequena, "image/png")).ok, false);

  const grande = await sharp({
    create: { width: 3000, height: 2000, channels: 4, background: "#3a6" },
  })
    .withMetadata({ exif: { IFD0: { Copyright: "Ficticio" } } })
    .webp()
    .toBuffer();
  const r = await procesarFoto(grande, "image/webp");
  assert.ok(r.ok);
  assert.equal(r.ancho, 1600);
  assert.equal(r.alto, 1067);
  const meta = await sharp(r.datos).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.exif, undefined);

  assert.equal(validarFotoLocal("image/jpeg", 1000), null);
  assert.ok(validarFotoLocal("application/pdf", 1000));
  assert.ok(validarFotoLocal("image/png", 0));
});

test("el formulario solo acepta rutas del vehículo, sin vistas repetidas", () => {
  const v = randomUUID();
  const ruta = () => rutaFoto(v, randomUUID());
  const cinco = ["frente", "posterior", "izquierda", "derecha", "tablero"].map(
    (tipo) => ({ tipo, ruta: ruta() }),
  );
  const ok = fotosDesdeFormulario(JSON.stringify(cinco), v);
  assert.ok(ok.ok);
  assert.equal(avisoFotosFaltantes(ok.fotos), null);
  assert.match(avisoFotosFaltantes(cinco.slice(1)) ?? "", /frente/);
  assert.equal(
    fotosDesdeFormulario(JSON.stringify(cinco), randomUUID()).ok,
    false,
  );
  assert.equal(
    fotosDesdeFormulario(JSON.stringify([...cinco, cinco[0]]), v).ok,
    false,
  );
  assert.equal(fotosDesdeFormulario("{no es json", v).ok, false);
  assert.equal(
    fotosDesdeFormulario(
      JSON.stringify([{ tipo: "frente", ruta: "../otro.jpg" }]),
      v,
    ).ok,
    false,
  );
});

test("el ingreso guarda las 5 fotos obligatorias en el bucket privado y nada se borra", async () => {
  const { db, como, uno, subir, foto, cincoFotos, vehiculo } =
    await baseEvidencias();
  try {
    const bucket = (
      await db.query<{ public: boolean; file_size_limit: number }>(
        "select public,file_size_limit from storage.buckets where id='evidencias'",
      )
    ).rows[0];
    assert.deepEqual(bucket, { public: false, file_size_limit: 8388608 });

    const v = await vehiculo("EVD101");
    const ingresar = (fotos: unknown) =>
      uno<string>("select public.ingresar_visita_evidencia($1)::text r", [
        { vehiculo_id: v, kilometraje: 1200, ...datosActa("ingreso"), fotos },
      ]);

    // Storage: caja y mecánico no suben; la ruta debe seguir el formato.
    await como("caja");
    await assert.rejects(foto(v), /row-level security/);
    await como("mecanico");
    await assert.rejects(foto(v), /row-level security/);
    await como("vendedor");
    await assert.rejects(subir(`publico/${v}.jpg`), /row-level security/);

    // Faltan vistas obligatorias: no se crea la visita.
    const cuatro = (await cincoFotos(v)).slice(0, 4);
    await assert.rejects(
      ingresar(cuatro),
      /Faltan fotos obligatorias: tablero/,
    );
    await assert.rejects(ingresar([]), /Faltan fotos obligatorias/);
    assert.equal(
      await uno<number>(
        "select count(*)::int r from public.visitas where vehiculo_id=$1",
        [v],
      ),
      0,
    );

    // Un archivo que no es JPG (según Storage) o de otro usuario se rechaza.
    const conPdf = [
      ...cuatro,
      {
        tipo: "tablero",
        ruta: await subir(
          `vehiculo/${v}/foto-${randomUUID()}.jpg`,
          "application/pdf",
        ),
      },
    ];
    await assert.rejects(ingresar(conPdf), /no es una imagen JPG/);
    await como("admin");
    const ajena = await foto(v);
    await como("vendedor");
    await assert.rejects(
      ingresar([...cuatro, { tipo: "tablero", ruta: ajena }]),
      /no se subió correctamente/,
    );
    const otro = await vehiculo("EVD102");
    await como("vendedor");
    await assert.rejects(
      ingresar([...cuatro, { tipo: "tablero", ruta: await foto(otro) }]),
      /no corresponde a este vehículo/,
    );
    await assert.rejects(
      ingresar([...cuatro, { tipo: "techo", ruta: await foto(v) }]),
      /Indica qué muestra cada foto/,
    );

    // Caja no registra ingresos.
    await como("caja");
    await assert.rejects(ingresar([]), /Acceso denegado/);

    // Caso feliz: las cinco vistas y un detalle de daño.
    await como("vendedor");
    const fotos = [
      ...(await cincoFotos(v)),
      { tipo: "dano", ruta: await foto(v), nota: "Rayón en la puerta" },
    ];
    // PT-21.1: sin motivo de ingreso no se crea la visita.
    await assert.rejects(
      uno<string>("select public.ingresar_visita_evidencia($1)::text r", [
        {
          vehiculo_id: v,
          kilometraje: 1200,
          ...datosActa("ingreso"),
          motivo_ingreso: " ",
          fotos,
        },
      ]),
      /motivo de ingreso/,
    );
    const visita = (await ingresar(fotos))!;
    // El motivo queda en la orden de trabajo que nace con el ingreso.
    assert.equal(
      await uno<string>(
        "select motivo_ingreso r from public.ordenes_trabajo where visita_id=$1",
        [visita],
      ),
      "Mantenimiento preventivo",
    );
    const guardadas = (
      await db.query<{
        tipo: string;
        momento: string;
        con_acta: boolean;
        bytes: number;
        visible_cliente: boolean;
      }>(
        `select f.tipo,f.momento,f.acta_id=a.id con_acta,f.bytes,f.visible_cliente
         from public.fotos_visita f join public.actas a on a.visita_id=f.visita_id and a.tipo='ingreso'
         where f.visita_id=$1 order by f.tipo`,
        [visita],
      )
    ).rows;
    assert.equal(guardadas.length, 6);
    assert.ok(
      guardadas.every(
        (f) =>
          f.momento === "ingreso" &&
          f.con_acta &&
          f.bytes === 250000 &&
          !f.visible_cliente,
      ),
    );
    // La misma foto no se registra dos veces ni se duplica una vista vigente.
    await assert.rejects(
      uno("select public.registrar_fotos_visita($1,'ingreso',$2) r", [
        visita,
        [fotos[0]],
      ]),
      /ya está registrada/,
    );
    await assert.rejects(
      uno("select public.registrar_fotos_visita($1,'ingreso',$2) r", [
        visita,
        [{ tipo: "frente", ruta: await foto(v) }],
      ]),
      /Ya hay una foto vigente de frente/,
    );
    // Avance solo mientras se trabaja; salida solo con el vehículo listo.
    await assert.rejects(
      uno("select public.registrar_fotos_visita($1,'avance',$2) r", [
        visita,
        [{ tipo: "dano", ruta: await foto(v) }],
      ]),
      /mientras se trabaja/,
    );
    await assert.rejects(
      uno("select public.registrar_fotos_visita($1,'salida',$2) r", [
        visita,
        [{ tipo: "frente", ruta: await foto(v) }],
      ]),
      /listo o entregado/,
    );

    // Lectura: admin, vendedor y caja; el mecánico no ve fotos ni archivos.
    await como("caja");
    assert.equal(
      await uno<number>(
        "select count(*)::int r from public.fotos_visita where visita_id=$1",
        [visita],
      ),
      6,
    );
    const frente = (await uno<string>(
      "select id::text r from public.fotos_visita where visita_id=$1 and tipo='frente'",
      [visita],
    ))!;
    await como("mecanico");
    assert.equal(
      await uno<number>("select count(*)::int r from public.fotos_visita"),
      0,
    );
    assert.equal(
      await uno<number>(
        "select count(*)::int r from storage.objects where bucket_id='evidencias'",
      ),
      0,
    );

    // Visible al cliente: admin o vendedor.
    await assert.rejects(
      uno("select public.marcar_foto_visible($1,true) r", [frente]),
      /Acceso denegado/,
    );
    await como("vendedor");
    await uno("select public.marcar_foto_visible($1,true) r", [frente]);

    // Nada se borra: solo el admin anula, con motivo; luego se puede reemplazar.
    await assert.rejects(
      uno("select public.anular_foto_visita($1,'Foto borrosa') r", [frente]),
      /Solo administración/,
    );
    await como("admin");
    await assert.rejects(
      uno("select public.anular_foto_visita($1,'no') r", [frente]),
      /motivo/,
    );
    await uno("select public.anular_foto_visita($1,'Foto borrosa') r", [
      frente,
    ]);
    await assert.rejects(
      uno("select public.anular_foto_visita($1,'Otra vez') r", [frente]),
      /ya anulada/,
    );
    await como("vendedor");
    assert.equal(
      await uno<number>(
        "select public.registrar_fotos_visita($1,'ingreso',$2) r",
        [visita, [{ tipo: "frente", ruta: await foto(v) }]],
      ),
      1,
    );
    await assert.rejects(
      db.query("delete from public.fotos_visita where id=$1", [frente]),
      /permission denied/,
    );
    await assert.rejects(
      db.query("update public.fotos_visita set nota='x' where id=$1", [frente]),
      /permission denied/,
    );
    assert.equal(
      await uno<number>(
        "select count(*)::int r from public.auditoria where tabla='fotos_visita'",
      ).catch(() => -1),
      0, // el vendedor no lee la auditoría
    );
    await como("admin");
    assert.ok(
      (await uno<number>(
        "select count(*)::int r from public.auditoria where tabla='fotos_visita'",
      ))! >= 9,
    );

    // Salida con fotos: se registran junto con el acta de salida.
    await db.exec("reset role");
    await db.query("update public.visitas set estado='listo' where id=$1", [
      visita,
    ]);
    await como("vendedor");
    const salida = [{ tipo: "frente", ruta: await foto(v) }];
    await assert.rejects(
      uno("select public.entregar_visita_evidencia($1) r", [
        {
          id: visita,
          kilometraje: 1300,
          ...datosActa("salida"),
          fotos: [{ tipo: "frente", ruta: "vehiculo/x/foto-y.jpg" }],
        },
      ]),
      /no corresponde a este vehículo/,
    );
    await uno("select public.entregar_visita_evidencia($1) r", [
      { id: visita, kilometraje: 1300, ...datosActa("salida"), fotos: salida },
    ]);
    const final = await db.query<{ estado: string; fotos: number }>(
      `select v.estado,(select count(*)::int from public.fotos_visita f join public.actas a on a.id=f.acta_id
        where f.visita_id=v.id and f.momento='salida' and a.tipo='salida') fotos
       from public.visitas v where v.id=$1`,
      [visita],
    );
    assert.deepEqual(final.rows[0], { estado: "entregado", fotos: 1 });
  } finally {
    await db.close();
  }
});
