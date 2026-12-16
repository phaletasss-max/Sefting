import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import {
  actaIngreso,
  baseEvidencias,
  datosActa,
} from "./evidencias-fixture.ts";
import {
  firmasDibujadas,
  lienzoFirma,
  puntoFirma,
} from "../src/lib/sistema/evidencias.ts";
import { procesarFirma } from "../src/lib/sistema/evidencias-servidor.ts";
import { datosActaVisita } from "../src/lib/sistema/actas.ts";
import {
  huella,
  reconstruirVersionFirma,
} from "../src/lib/sistema/archivo-version-firma.ts";
import { versionesFirmaActa } from "../src/lib/sistema/versiones-firma-acta.ts";
import { renderActa } from "../src/lib/sistema/actas-pdf.ts";
import { renderActaCompacta } from "../src/lib/sistema/acta-compacta-pdf.ts";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";

/** PNG del tamaño del lienzo, con un trazo o vacío. */
async function lienzo(trazo: boolean) {
  const { ancho, alto } = lienzoFirma;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}">${
    trazo
      ? '<path d="M40 150 C 120 20, 200 180, 300 60 S 500 160, 560 80" stroke="#172133" stroke-width="3" fill="none"/>'
      : ""
  }</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

test("la firma debe ser un PNG del lienzo con trazo", async () => {
  const firma = await lienzo(true);
  const r = await procesarFirma(firma);
  assert.ok(r.ok);
  assert.equal((await sharp(r.datos).metadata()).format, "png");
  assert.match(
    (await procesarFirma(await lienzo(false))).ok ? "" : "vacía",
    /vacía/,
  );
  const jpg = await sharp(firma).jpeg().toBuffer();
  assert.equal((await procesarFirma(jpg)).ok, false);
  const otraMedida = await sharp(firma).resize(300, 100).png().toBuffer();
  assert.equal((await procesarFirma(otraMedida)).ok, false);
  assert.equal(
    (await procesarFirma(new TextEncoder().encode("no es imagen"))).ok,
    false,
  );

  const url = "data:image/png;base64," + firma.toString("base64");
  const leidas = firmasDibujadas({ firma_cliente: url, firma_taller: "" });
  assert.ok(leidas.ok);
  assert.deepEqual(
    leidas.firmas.map((f) => f.firmante),
    ["cliente"],
  );
  assert.equal(
    firmasDibujadas({ firma_taller: "data:image/svg+xml;base64,AAAA" }).ok,
    false,
  );
  const r2 = { left: 10, top: 20, width: 300, height: 100 };
  assert.deepEqual(puntoFirma(160, 70, r2, 600, 200), { x: 300, y: 100 });
  assert.deepEqual(puntoFirma(-10, 150, r2, 600, 200), { x: 0, y: 200 });
  assert.equal(puntoFirma(0, 0, { ...r2, width: 0 }, 600, 200), null);
});

test("las firmas en pantalla identifican al firmante, nada se borra y se imprimen", async () => {
  const { db, como, uno, subir, cincoFotos, vehiculo } = await baseEvidencias();
  try {
    const v = await vehiculo("FIR101");
    const firma = (tipo = "image/png", tamano = 20_000) =>
      subir(`vehiculo/${v}/firma-${randomUUID()}.png`, tipo, tamano);
    await como("vendedor");
    const ingresar = async (firmas: unknown) =>
      uno<string>("select public.ingresar_visita_evidencia($1)::text r", [
        {
          vehiculo_id: v,
          kilometraje: 1200,
          ...datosActa("ingreso"),
          fotos: await cincoFotos(v),
          firmas,
        },
      ]);

    // La firma del cliente exige saber quién firma.
    await assert.rejects(
      ingresar([{ firmante: "cliente", ruta: await firma() }]),
      /nombre y la calidad de quien firma/,
    );
    // PT-20/21: la recepción preliminar no se firma como acta de ingreso.
    await assert.rejects(
      ingresar([{ firmante: "taller", ruta: await firma() }]),
      /se firma cuando se emite/,
    );
    const visita = (await ingresar([]))!;
    // PT-20: cada firma se registra sobre el PDF exacto presentado antes de firmar. Lo guarda
    // el servidor con la clave de servicio en nombre del usuario; aquí el PDF es ficticio.
    const presentados = new Map<string, Buffer>();
    const comoServicio = async <T>(sql: string, valores: unknown[]) => {
      await db.exec("reset role; set role service_role");
      try {
        return await uno<T>(sql, valores);
      } finally {
        await db.exec("reset role; set role authenticated");
      }
    };
    const guardarPresentacion = (valores: unknown[]) =>
      comoServicio<{ id: string; sha256: string }>(
        "select public.presentar_acta_firma_servicio($1,$2,$3,$4,$5,$6) r",
        valores,
      );
    const presentar = async (tipo: "ingreso" | "salida") => {
      const contenido = await uno<string>(
        "select public.huella_acta_firma_erp($1,$2) r",
        [visita, tipo],
      );
      const actor = await uno<string>("select auth.uid()::text r");
      const pdf = Buffer.from("%PDF-1.4 documento ficticio " + randomUUID());
      const r = await guardarPresentacion([
        visita,
        tipo,
        actor,
        pdf.toString("base64"),
        huella(pdf),
        contenido,
      ]);
      presentados.set(r!.id, pdf);
      return r!.id;
    };
    const firmarEn = async (tipo: "ingreso" | "salida", firmas: unknown) =>
      uno<number>("select public.registrar_firmas_acta($1,$2,$3,$4) r", [
        visita,
        tipo,
        firmas,
        await presentar(tipo),
      ]);
    const firmar = (firmas: unknown) => firmarEn("ingreso", firmas);
    await assert.rejects(
      firmar([{ firmante: "taller", ruta: await firma() }]),
      /se firma cuando se emite/,
    );
    // El cliente autoriza y se emite el acta con quien entrega el vehículo.
    for (const estado of ["cotizado", "aprobado"])
      await db.query("select public.avanzar_visita($1)", [
        { id: visita, estado, descripcion: "Diagnóstico", subtotal: "50" },
      ]);
    await db.query("select public.completar_acta($1,'ingreso',$2)", [
      visita,
      actaIngreso({
        firmante_nombre: "Luis Quispe",
        firmante_documento: "40123456",
        firmante_calidad: "propietario",
      }),
    ]);
    // El archivo debe ser PNG de hasta 512 KB.
    await assert.rejects(
      firmar([{ firmante: "cliente", ruta: await firma("image/jpeg") }]),
      /PNG de hasta 512 KB/,
    );
    await assert.rejects(
      firmar([
        { firmante: "cliente", ruta: await firma("image/png", 600_000) },
      ]),
      /PNG de hasta 512 KB/,
    );
    await assert.rejects(
      firmar([{ firmante: "testigo", ruta: await firma() }]),
      /Indica quién firma/,
    );
    const huellaIngreso = () =>
      uno<string>("select public.huella_acta_firma_erp($1,'ingreso') r", [
        visita,
      ]);
    const huellaSinFirmas = await huellaIngreso();
    assert.equal(
      await firmar([
        { firmante: "cliente", ruta: await firma() },
        { firmante: "taller", ruta: await firma() },
      ]),
      2,
    );
    // El PDF imprime las firmas vigentes: registrar una cambia la huella del contenido.
    assert.notEqual(await huellaIngreso(), huellaSinFirmas);
    const guardadas = (
      await db.query<{
        firmante: string;
        nombre: string;
        documento: string | null;
        calidad: string;
      }>(
        `select f.firmante,f.nombre,f.documento,f.calidad from public.firmas_acta f
         join public.actas a on a.id=f.acta_id where a.visita_id=$1 order by f.firmante`,
        [visita],
      )
    ).rows;
    assert.deepEqual(guardadas, [
      {
        firmante: "cliente",
        nombre: "Luis Quispe",
        documento: "40123456",
        calidad: "propietario",
      },
      {
        firmante: "taller",
        nombre: "Perfil vendedor",
        documento: null,
        calidad: "taller",
      },
    ]);
    const versiones = async (tipo: "ingreso" | "salida") =>
      versionesFirmaActa.parse(
        await uno("select public.versiones_firma_acta_erp($1,$2) r", [
          visita,
          tipo,
        ]),
      );
    const original = await versiones("ingreso");
    const resumenInicial = await uno<
      Array<{
        firma: string;
        sha256: string | null;
        bytes: number | null;
        anulada: string | null;
      }>
    >("select public.archivos_versiones_firma_acta_erp($1,'ingreso') r", [
      visita,
    ]);
    assert.equal(resumenInicial?.length, 2);
    assert.ok(
      resumenInicial?.every((x) => x.sha256 === null && x.bytes === null),
    );
    assert.equal(original.length, 2);
    assert.ok(
      original.every(
        (x) =>
          x.fotos.length === 5 &&
          x.contexto.vehiculo.placa === "FIR101" &&
          x.contexto.actas.length === 1,
      ),
    );
    assert.ok(original.every((x) => x.contexto.trabajos.length === 0));
    await db.exec("reset role");
    await assert.rejects(
      db.query(
        "update privado.versiones_firma_acta set contexto='{}' where firma_id=$1",
        [original[0].firma_id],
      ),
      /inmutable/,
    );
    await como("vendedor");
    // Una firma vigente por firmante; caja no firma; solo el admin anula.
    await assert.rejects(
      firmar([{ firmante: "taller", ruta: await firma() }]),
      /ya tiene la firma del taller/,
    );
    const idTaller = (await uno<string>(
      `select f.id::text r from public.firmas_acta f join public.actas a on a.id=f.acta_id
       where a.visita_id=$1 and f.firmante='taller'`,
      [visita],
    ))!;
    await assert.rejects(
      uno("select public.anular_firma_acta($1,'Firma ilegible') r", [idTaller]),
      /Solo administración/,
    );
    await assert.rejects(
      db.query("delete from public.firmas_acta where id=$1", [idTaller]),
      /permission denied/,
    );
    await como("caja");
    await assert.rejects(firmar([]), /Acceso denegado/);
    assert.equal(
      await uno<number>("select count(*)::int r from public.firmas_acta"),
      2,
    );
    await como("mecanico");
    assert.equal(
      await uno<number>("select count(*)::int r from public.firmas_acta"),
      0,
    );
    await assert.rejects(
      uno("select public.versiones_firma_acta_erp($1,'ingreso') r", [visita]),
      /Acceso denegado/,
    );
    await como("admin");
    await uno("select public.anular_firma_acta($1,'Firma ilegible') r", [
      idTaller,
    ]);
    const nueva = `vehiculo/${v}/firma-${randomUUID()}.png`;
    await subir(nueva, "image/png", 18_000);
    assert.equal(await firmar([{ firmante: "taller", ruta: nueva }]), 1);
    assert.equal(
      await uno<string>(
        `select f.nombre r from public.firmas_acta f join public.actas a on a.id=f.acta_id
         where a.visita_id=$1 and f.firmante='taller' and f.anulada is null`,
        [visita],
      ),
      "Perfil admin",
    );

    // PT-20: reglas del documento presentado.
    await assert.rejects(
      uno("select public.registrar_firmas_acta($1,'ingreso',$2) r", [
        visita,
        [{ firmante: "taller", ruta: await firma() }],
      ]),
      /Genera el documento a firmar/,
    );
    const contenido = (await uno<string>(
      "select public.huella_acta_firma_erp($1,'ingreso') r",
      [visita],
    ))!;
    const actorAdmin = (await uno<string>("select auth.uid()::text r"))!;
    const falso = Buffer.from("%PDF-1.4 otro");
    // Un usuario no puede guardar el PDF: solo el servidor de la app.
    await assert.rejects(
      uno(
        "select public.presentar_acta_firma_servicio($1,'ingreso',$2,$3,$4,$5) r",
        [
          visita,
          actorAdmin,
          falso.toString("base64"),
          huella(falso),
          contenido,
        ],
      ),
      /permission denied/,
    );
    await assert.rejects(
      guardarPresentacion([
        visita,
        "ingreso",
        actorAdmin,
        falso.toString("base64"),
        "0".repeat(64),
        contenido,
      ]),
      /Integridad del documento/,
    );
    const noPdf = Buffer.from("no es pdf");
    await assert.rejects(
      guardarPresentacion([
        visita,
        "ingreso",
        actorAdmin,
        noPdf.toString("base64"),
        huella(noPdf),
        contenido,
      ]),
      /Integridad del documento/,
    );
    await assert.rejects(
      guardarPresentacion([
        visita,
        "ingreso",
        actorAdmin,
        falso.toString("base64"),
        huella(falso),
        "x",
      ]),
      /Documento inválido/,
    );
    for (const actor of [
      "00000000-0000-4000-8000-000000000904",
      "00000000-0000-4000-8000-000000000903",
      randomUUID(),
    ])
      await assert.rejects(
        guardarPresentacion([
          visita,
          "ingreso",
          actor,
          falso.toString("base64"),
          huella(falso),
          contenido,
        ]),
        /Acceso denegado/,
      );
    // El documento lo firma quien lo preparó.
    const deAdmin = await presentar("ingreso");
    await como("vendedor");
    const otra = `vehiculo/${v}/firma-${randomUUID()}.png`;
    await subir(otra, "image/png", 18_000);
    await assert.rejects(
      uno("select public.registrar_firmas_acta($1,'ingreso',$2,$3) r", [
        visita,
        [{ firmante: "taller", ruta: otra }],
        deAdmin,
      ]),
      /que preparaste tú/,
    );
    await como("admin");
    // Si el acta cambia después de presentar el documento, la firma se rechaza.
    const vigente = await presentar("ingreso");
    await db.exec("reset role");
    await db.query(
      "update public.actas set observaciones = coalesce(observaciones,'') || ' (corregida)' where visita_id=$1 and tipo='ingreso'",
      [visita],
    );
    await assert.rejects(
      db.query(
        "update privado.presentaciones_firma_acta set sha256='x' where id=$1",
        [vigente],
      ),
      /inmutable/,
    );
    await como("admin");
    const otraTaller = `vehiculo/${v}/firma-${randomUUID()}.png`;
    await subir(otraTaller, "image/png", 18_000);
    await assert.rejects(
      uno("select public.registrar_firmas_acta($1,'ingreso',$2,$3) r", [
        visita,
        [{ firmante: "taller", ruta: otraTaller }],
        vigente,
      ]),
      /El acta cambió después de generar el documento/,
    );
    // Cada firma nueva queda unida a su documento, que se descarga con su huella.
    const enlazadas = (
      await db.query<{ presentacion: string }>(
        `select f.presentacion_id::text presentacion from public.firmas_acta f
         join public.actas a on a.id=f.acta_id where a.visita_id=$1 and a.tipo='ingreso' order by f.registrada`,
        [visita],
      )
    ).rows.map((x) => x.presentacion);
    assert.equal(enlazadas.length, 3);
    assert.ok(enlazadas.every((x) => presentados.has(x)));
    const descarga = await uno<{ sha256: string; pdf: string; tipo: string }>(
      "select public.presentacion_firma_acta_erp($1) r",
      [enlazadas[0]],
    );
    assert.equal(descarga?.tipo, "ingreso");
    assert.deepEqual(
      Buffer.from(descarga!.pdf, "base64"),
      presentados.get(enlazadas[0]),
    );
    assert.equal(descarga?.sha256, huella(presentados.get(enlazadas[0])!));
    await como("mecanico");
    await assert.rejects(
      uno("select public.presentacion_firma_acta_erp($1) r", [enlazadas[0]]),
      /Acceso denegado/,
    );
    await como("admin");

    const posteriores = await versiones("ingreso");
    assert.equal(posteriores.length, 3);
    for (const x of original) {
      const p = posteriores.find((y) => y.firma_id === x.firma_id);
      assert.deepEqual(p?.contexto, x.contexto);
      assert.deepEqual(p?.fotos, x.fotos);
      if (x.firma_id === idTaller) assert.ok(p?.anulada);
    }
    // Salida: firmas junto con el acta de salida (quien recibe).
    await db.exec("reset role");
    await db.query("update public.visitas set estado='listo' where id=$1", [
      visita,
    ]);
    // La visita tiene cotización y esta prueba no registra la venta: el admin autoriza.
    await como("admin");
    await db.query("select public.autorizar_entrega($1,$2)", [
      visita,
      "Prueba de firmas sin venta registrada",
    ]);
    await como("vendedor");
    // El objeto de Storage declara el tamaño real del PNG: la reconstrucción lo exige.
    const pngFirma = await lienzo(true);
    // La firma ya no viaja con la entrega: se registra sobre el acta de salida presentada.
    await assert.rejects(
      uno("select public.entregar_visita_evidencia($1) r", [
        {
          id: visita,
          kilometraje: 1300,
          ...datosActa("salida"),
          firmas: [{ firmante: "cliente", ruta: await firma() }],
        },
      ]),
      /Genera el documento a firmar/,
    );
    await uno("select public.entregar_visita_evidencia($1) r", [
      { id: visita, kilometraje: 1300, ...datosActa("salida") },
    ]);
    assert.equal(
      await firmarEn("salida", [
        {
          firmante: "cliente",
          ruta: await firma("image/png", pngFirma.length),
        },
      ]),
      1,
    );
    assert.equal(
      await uno<string>(
        `select f.nombre||'/'||f.calidad r from public.firmas_acta f join public.actas a on a.id=f.acta_id
         where a.visita_id=$1 and a.tipo='salida'`,
        [visita],
      ),
      "Rosa Díaz/conductor",
    );

    const salida = await versiones("salida");
    assert.equal(salida.length, 1);
    assert.equal(salida[0].contexto.actas[0].tipo, "salida");
    assert.equal(salida[0].firma.nombre, "Rosa Díaz");
    assert.equal(salida[0].contexto.trabajos.length, 0);
    assert.ok(salida[0].referencias.detalle_entrega);
    // Reconstrucción real del PDF: valida firma, todas las fotos y manifiesto SHA-256.
    const jpgFoto = await sharp(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#789"/></svg>',
      ),
    )
      .jpeg()
      .toBuffer();
    const objetos = new Map<string, Uint8Array>([
      [salida[0].firma.ruta, pngFirma],
      // JPEG real completado hasta el tamaño que declara el objeto de Storage.
      ...salida[0].fotos.map(
        (f) =>
          [
            f.ruta,
            Buffer.concat([jpgFoto, Buffer.alloc(f.bytes - jpgFoto.length)]),
          ] as [string, Uint8Array],
      ),
    ]);
    const reconstruida = await reconstruirVersionFirma(
      salida[0],
      async (ruta) => objetos.get(ruta) ?? null,
      new Date("2026-12-14T12:00:00.000Z"),
    );
    assert.equal(huella(reconstruida.pdf), reconstruida.sha256);
    assert.equal(reconstruida.manifiesto.firma, huella(pngFirma));
    assert.deepEqual(
      Object.keys(reconstruida.manifiesto.fotos).sort(),
      salida[0].fotos.map((f) => f.id).sort(),
    );
    assert.ok((await PDFDocument.load(reconstruida.pdf)).getPageCount() >= 2);
    await assert.rejects(
      reconstruirVersionFirma(salida[0], async () => null, new Date()),
      /Firma no verificable/,
    );
    // Archivo de copia: permisos, manifiesto, huella e inmutabilidad. Los bytes son un PDF ficticio.
    const doc = await PDFDocument.create();
    doc.addPage();
    const bytes = await doc.save();
    const hash = huella(bytes),
      base64 = Buffer.from(bytes).toString("base64");
    const version = salida[0],
      manifest = {
        firma: "a".repeat(64),
        fotos: Object.fromEntries(
          version.fotos.map((f) => [f.id, "b".repeat(64)]),
        ),
      };
    const guardar = (sha: string) =>
      uno("select public.archivar_version_firma_servicio($1,$2,$3,$4,$5) r", [
        version.firma_id,
        "00000000-0000-4000-8000-000000000901",
        base64,
        sha,
        manifest,
      ]);
    await assert.rejects(guardar(hash), /permission denied/);
    await db.exec("reset role; set role service_role");
    await assert.rejects(guardar("0".repeat(64)), /Integridad del PDF/);
    assert.equal(await guardar(hash), hash);
    assert.equal(await guardar(hash), hash);
    await como("caja");
    const archivado = await uno<{ sha256: string; pdf: string }>(
      "select public.archivo_version_firma_erp($1,true) r",
      [version.firma_id],
    );
    assert.equal(archivado?.sha256, hash);
    assert.equal(huella(Buffer.from(archivado!.pdf, "base64")), hash);
    const resumenArchivado = await uno<
      Array<{
        firma: string;
        sha256: string | null;
        bytes: number | null;
        anulada: string | null;
      }>
    >("select public.archivos_versiones_firma_acta_erp($1,'salida') r", [
      visita,
    ]);
    assert.equal(resumenArchivado?.length, 1);
    assert.deepEqual(
      {
        firma: resumenArchivado?.[0].firma,
        sha256: resumenArchivado?.[0].sha256,
        bytes: resumenArchivado?.[0].bytes,
      },
      { firma: version.firma_id, sha256: hash, bytes: bytes.length },
    );
    await como("mecanico");
    await assert.rejects(
      uno("select public.archivo_version_firma_erp($1,true) r", [
        version.firma_id,
      ]),
      /Acceso denegado/,
    );
    await assert.rejects(
      uno("select public.archivos_versiones_firma_acta_erp($1,'salida') r", [
        visita,
      ]),
      /Acceso denegado/,
    );
    await db.exec("reset role");
    await assert.rejects(
      db.query(
        "delete from privado.archivos_version_firma_acta where firma_id=$1",
        [version.firma_id],
      ),
      /inmutable/,
    );
    await como("vendedor");
    // PDF: el acta impresa lleva las dos firmas digitales y la detallada también.
    const datos = datosActaVisita.parse(
      await uno("select public.acta_visita_erp($1) r", [visita]),
    );
    const png = await lienzo(true);
    const evidencia = {
      firmas: {
        cliente: {
          png,
          nombre: "Luis Quispe",
          registrada: "2026-12-04T15:00:00Z",
        },
        taller: {
          png,
          nombre: "Perfil admin",
          registrada: "2026-12-04T15:01:00Z",
        },
      },
    };
    const sin = await renderActa(datos, "ingreso", null);
    const con = await renderActa(datos, "ingreso", null, false, evidencia);
    assert.ok(con.byteLength > sin.byteLength + 1000);
    assert.ok((await PDFDocument.load(con)).getPageCount() >= 1);
    const logo = await prepararLogo({}, false);
    assert.ok(logo);
    const conEmpresa = {
      ...datos,
      empresa: {
        nombre: "Empresa ficticia SAC",
        nombre_comercial: "Ficticia",
        ruc: "20000000001",
        direccion: "Av. Ficticia 123",
        telefono: "",
      },
    };
    const compacta = await renderActaCompacta(
      conEmpresa,
      "ingreso",
      logo,
      {},
      false,
      evidencia,
    );
    assert.equal((await PDFDocument.load(compacta)).getPageCount(), 1);
    // Un PNG dañado no impide imprimir: queda la línea para firmar en papel.
    await renderActa(datos, "ingreso", null, false, {
      firmas: {
        cliente: {
          png: new Uint8Array([1, 2, 3]),
          nombre: "X",
          registrada: "2026-12-04T15:00:00Z",
        },
      },
    });
  } finally {
    await db.close();
  }
});
