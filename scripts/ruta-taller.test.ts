import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { aprobarCalidadSql, prepararTaller } from "./taller-fixture.ts";
import {
  actaDesdeFormulario,
  datosActaVisita,
  puntosRevision,
} from "../src/lib/sistema/actas.ts";
import {
  coincideDetalle,
  lineasConformidad,
} from "../src/lib/sistema/acta-comercial.ts";
import { renderActaCompacta } from "../src/lib/sistema/acta-compacta-pdf.ts";
import {
  aprobacionCotizacion,
  esRecepcionPreliminar,
  textoCotizacionIngreso,
} from "../src/lib/sistema/acta-comercial.ts";
import {
  prepararCotizacionDocumento,
  referenciaCotizacion,
} from "../src/lib/sistema/cotizacion-documento.ts";
import { renderCotizacion } from "../src/lib/sistema/cotizacion-pdf.ts";
import {
  datosDocumentoVenta,
  ventaParaDocumento,
} from "../src/lib/sistema/documentos-venta/desde-venta.ts";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";
import { revisarVenta } from "../src/lib/sistema/documentos-venta/modelo.ts";
import {
  renderFactura,
  renderNota,
} from "../src/lib/sistema/documentos-venta/pdf.ts";
import { datosEmpresaErp } from "../src/lib/sistema/empresa-datos.ts";
import { payloadEmision } from "../src/lib/sistema/cpe/pse.ts";

/**
 * Simulación de la ruta del taller pedida por el negocio (2026-12-08), con las mismas
 * funciones de la base que usan las pantallas y datos ficticios:
 * cliente y vehículo → ingreso solo para revisión → diagnóstico → cotización con servicio y
 * repuesto → aprobación del cliente → acta de ingreso completada con lo anterior → orden de
 * trabajo del mecánico → control de calidad → venta y cobro → comprobante → acta de salida
 * conforme → historial y seguimiento.
 *
 * Cada documento que recibe el cliente (cotización, actas, nota de venta y factura) se genera
 * con los datos de la simulación, igual que en sus rutas de PDF. Para revisarlos a mano:
 *   RUTA_PDF=<carpeta> node --experimental-strip-types --test scripts/ruta-taller.test.ts
 * Son datos ficticios; la carpeta no se sube al repositorio.
 */
const carpetaPdf = process.env.RUTA_PDF?.trim();

/** Verifica que el PDF abre y, si se pidió con RUTA_PDF, lo guarda. */
async function documento(nombre: string, bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes);
  assert.ok(pdf.getPageCount() >= 1, nombre);
  if (!carpetaPdf) return;
  await mkdir(carpetaPdf, { recursive: true });
  await writeFile(join(carpetaPdf, nombre), bytes);
}

/** Campos del acta con todos los puntos «bien» salvo los indicados. */
function acta(tipo: "ingreso" | "salida", cambios: Record<string, string>) {
  const resultado = actaDesdeFormulario(
    {
      combustible: "1/2",
      ...Object.fromEntries(
        puntosRevision.map(([clave]) => [`revision_${clave}`, "bien"]),
      ),
      ...cambios,
    },
    tipo,
  );
  assert.ok(resultado.ok, resultado.ok ? "" : resultado.error);
  return resultado.datos;
}

test("ruta del taller: del ingreso para revisión a la entrega conforme, con su factura y su historial", async () => {
  const { db, ids, como, uno, filas, avanzar, orden } = await prepararTaller();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('RT-PASTILLA','Pastillas de freno delanteras ficticias','Frenos','Prueba','','NIU','almacenable',true,60,150),
        ('RT-SERV-FRENOS','Cambio de pastillas de freno delanteras','Servicios','Taller','','ZZ','servicio',true,0,80);
      insert into public.existencias values ('RT-E1','RT-PASTILLA','ALM01',4);
    `);

    // 0. Configuración inicial (una sola vez): datos del emisor para los comprobantes.
    //    Datos ficticios: el RUC cumple el dígito verificador pero no es de una empresa real.
    await como("admin");
    await db.query("select public.actualizar_empresa_erp($1)", [
      {
        nombre: "Taller de Prueba S.A.C.",
        nombre_comercial: "Taller Prueba",
        ruc: "20600000005",
        direccion: "Av. Ficticia 123",
        ciudad: "Arequipa",
        telefono: "054 000000",
        telefono_secundario: "",
        whatsapp: "51900000000",
        email: "contacto@ejemplo.pe",
        rubro: "Mecánica automotriz",
        eslogan: "Servicio de prueba",
        cuentas_bancarias: "",
      },
    ]);
    const empresa = datosEmpresaErp.parse(
      await uno("select public.empresa_erp() as r"),
    );
    assert.ok(empresa);
    // Sin logo cargado en la base, los PDF usan el logo de respaldo del sitio.
    const logo = await prepararLogo({}, false);
    assert.ok(logo);

    // 1. El cliente llega: se registra el cliente (con RUC, para factura) y su vehículo.
    await como("vendedor");
    const vehiculo = await uno<string>(
      "select public.registrar_vehiculo($1)::text as r",
      [
        {
          cliente_id: "",
          nombre: "Transportes Ficticios S.A.C.",
          documento: "20123456786",
          telefono: "999888777",
          placa: "RUT123",
          marca: "Marca ficticia",
          modelo: "Modelo ficticio",
          anio: 2019,
          color: "Blanco",
          kilometraje: 45200,
        },
      ],
    );
    assert.ok(vehiculo);

    // 2. Ingreso solo para revisar el carro: kilometraje, combustible y motivo.
    //    El acta de ingreso nace con esos datos y la revisión vacía.
    const visita = await uno<string>(
      "select public.ingresar_visita_ot($1)::text as r",
      [
        {
          vehiculo_id: vehiculo,
          kilometraje: 45210,
          combustible: "1/2",
          motivo_ingreso: "Revisión de frenos",
          problemas_reportados: "Chirrido al frenar",
        },
      ],
    );
    assert.ok(visita);
    const ot = await orden(visita);
    assert.ok(ot);

    /**
     * Datos y referencias del acta como en /sistema/documento/[tipo]/[id]: el número de la
     * orden y la cotización aprobada de la visita.
     */
    const datosActa = async (tipo: "ingreso" | "salida") => {
      const datos = datosActaVisita.parse(
        await uno("select public.acta_visita_erp($1) as r", [visita]),
      );
      const o = await uno<{
        codigo: string;
        motivo_ingreso: string | null;
        problemas_reportados: string | null;
      }>(
        "select jsonb_build_object('codigo',codigo,'motivo_ingreso',motivo_ingreso,'problemas_reportados',problemas_reportados) as r from public.ordenes_trabajo where id=$1",
        [ot],
      );
      assert.ok(o);
      if (datos.orden) Object.assign(datos.orden, o);
      const registro = await uno<{ id: string; revisada_en: string | null }>(
        "select jsonb_build_object('id',id,'revisada_en',revisada_en) as r from public.actas where visita_id=$1 and tipo=$2",
        [visita, tipo],
      );
      assert.ok(registro);
      const aprobada = await uno<{ codigo: string; version: number }>(
        "select jsonb_build_object('codigo',q.codigo,'version',q.version,'aprobada_en',q.aprobada_en,'aprobada_nombre',q.aprobada_nombre,'aprobada_medio',q.aprobada_medio) as r from public.visitas v join public.cotizaciones_erp q on q.id=v.cotizacion_aprobada_id where v.id=$1",
        [visita],
      );
      return {
        datos,
        refs: {
          acta: registro.id,
          orden: o.codigo,
          cotizacion: aprobada ? referenciaCotizacion(aprobada) : undefined,
          revisadaEn: registro.revisada_en,
          aprobacion: aprobacionCotizacion.safeParse(aprobada).data ?? null,
        },
      };
    };
    assert.deepEqual(
      await filas(
        "select tipo, kilometraje, combustible, revision from public.actas where visita_id=$1",
        [visita],
      ),
      [
        {
          tipo: "ingreso",
          kilometraje: 45210,
          combustible: "1/2",
          revision: {},
        },
      ],
    );

    // El cliente recibe su enlace de seguimiento (PT-25.1) desde el ingreso.
    const token = "ruta-del-taller-" + randomUUID();
    const huella = createHash("sha256").update(token).digest("hex");
    await db.query("select public.emitir_enlace_portal_erp($1,$2)", [
      ot,
      huella,
    ]);

    // 3. Diagnóstico: el mecánico asignado revisa y deja su nota en la orden.
    await db.query("select public.asignar_mecanicos_ot($1,$2,$3)", [
      ot,
      [ids.mecanico],
      ids.mecanico,
    ]);
    await como("mecanico");
    await db.query("select public.cambiar_estado_ot($1,'en_diagnostico',$2)", [
      ot,
      "Inicio de la revisión de frenos",
    ]);
    await db.query("select public.agregar_nota_ot($1,$2)", [
      ot,
      "Diagnóstico: pastillas delanteras gastadas; discos dentro de medida",
    ]);

    // 4. Cotización: se eligen servicio y repuesto del inventario, con cantidad y precio.
    await como("vendedor");
    const cotizacion = randomUUID();
    await db.query(
      "select public.crear_cotizacion($1,$2,null,null,7,'Al contado','90 días en mano de obra',$3)",
      [
        cotizacion,
        visita,
        JSON.stringify([
          {
            producto_id: "RT-SERV-FRENOS",
            tipo: "servicio",
            descripcion: "Cambio de pastillas de freno delanteras",
            unidad: "ZZ",
            cantidad: "1",
            precio: "80.00",
            descuento: "0",
            afectacion: "gravado",
          },
          {
            producto_id: "RT-PASTILLA",
            tipo: "almacenable",
            descripcion: "Pastillas de freno delanteras ficticias",
            unidad: "NIU",
            cantidad: "1",
            precio: "150.00",
            descuento: "0",
            afectacion: "gravado",
          },
        ]),
      ],
    );
    await db.query("select public.enviar_cotizacion($1)", [cotizacion]);
    assert.equal(
      await uno<string>("select estado as r from public.visitas where id=$1", [
        visita,
      ]),
      "cotizado",
    );

    // Antes de autorizar, el documento de ingreso es la recepción preliminar: no es el acta
    // y no tiene hora de emisión.
    const recepcion = await datosActa("ingreso");
    assert.equal(esRecepcionPreliminar(recepcion.datos), true);
    assert.equal(recepcion.refs.revisadaEn, null);
    assert.equal(recepcion.refs.aprobacion, null);
    const recepcionPdf = await PDFDocument.load(
      await renderActaCompacta(
        recepcion.datos,
        "ingreso",
        logo,
        recepcion.refs,
      ),
    );
    assert.equal(recepcionPdf.getTitle(), "RECEPCIÓN PRELIMINAR DE VEHÍCULO");

    // 5. Aprobación del cliente: la visita queda aprobada y el repuesto, reservado.
    await db.query(
      "select public.aprobar_cotizacion($1,'Representante ficticio','firma')",
      [cotizacion],
    );
    assert.deepEqual(
      await filas(
        "select estado, cotizacion_aprobada_id::text as cotizacion from public.visitas where id=$1",
        [visita],
      ),
      [{ estado: "aprobado", cotizacion }],
    );
    const reserva = await uno<string>(
      "select id::text as r from public.reservas_stock_erp where cotizacion_id=$1",
      [cotizacion],
    );
    assert.ok(reserva);

    // La cotización aprobada se imprime con sus líneas, la vigencia y quién aprobó.
    const cotizacionPdf = prepararCotizacionDocumento(
      await uno(
        "select to_jsonb(r) as r from public.resumen_cotizaciones_erp r where id=$1",
        [cotizacion],
      ),
      empresa,
      {
        hoy: new Intl.DateTimeFormat("en-CA", {
          timeZone: "America/Lima",
        }).format(new Date()),
        documento: "20123456786",
        telefono: "999888777",
        vehiculo: "RUT123 · Marca ficticia · Modelo ficticio · 2019",
        cuentas: empresa.cuentas_bancarias,
      },
    );
    assert.ok(cotizacionPdf, "los importes de la cotización cuadran");
    assert.match(cotizacionPdf.estado ?? "", /^APROBADA/);
    await documento(
      "1-cotizacion.pdf",
      await renderCotizacion(cotizacionPdf, logo),
    );

    // 6. Acta de ingreso: con los datos ya registrados se completa la revisión
    //    (llaves, objetos, estado de cada punto) y quién firma por el cliente.
    await db.query("select public.completar_acta($1,'ingreso',$2)", [
      visita,
      acta("ingreso", {
        revision_pintura: "danado",
        detalle: "Rayón leve en la puerta delantera derecha",
        objetos: "Tarjeta de propiedad, gata y llave de ruedas",
        llaves: "2",
        firmante_nombre: "Representante ficticio",
        firmante_documento: "45678912",
        firmante_calidad: "representante",
      }),
    ]);
    const ingreso = await uno<Record<string, unknown>>(
      "select to_jsonb(a) as r from public.actas a where visita_id=$1 and tipo='ingreso'",
      [visita],
    );
    assert.equal(ingreso?.kilometraje, 45210);
    assert.equal(ingreso?.combustible, "1/2");
    assert.equal(ingreso?.firmante_documento, "45678912");
    assert.equal(
      (ingreso?.revision as { llaves?: number } | undefined)?.llaves,
      2,
    );
    // El acta cita la cotización aprobada con la misma referencia que su PDF.
    const actaIngreso = await datosActa("ingreso");
    assert.equal(actaIngreso.refs.cotizacion, cotizacionPdf.referencia);
    // La base fija la emisión del acta al registrar su revisión, después de la aprobación,
    // y el documento lo dice con las horas reales.
    assert.equal(esRecepcionPreliminar(actaIngreso.datos), false);
    assert.ok(actaIngreso.refs.revisadaEn && actaIngreso.refs.aprobacion);
    assert.ok(
      new Date(actaIngreso.refs.aprobacion.en) <=
        new Date(actaIngreso.refs.revisadaEn),
    );
    assert.equal(actaIngreso.refs.aprobacion.nombre, "Representante ficticio");
    assert.match(
      textoCotizacionIngreso(actaIngreso.datos, actaIngreso.refs) ?? "",
      /aprobada el .+ por Representante ficticio \(firma\), antes de emitir esta acta\.$/,
    );
    await documento(
      "2-acta-de-ingreso.pdf",
      await renderActaCompacta(
        actaIngreso.datos,
        "ingreso",
        logo,
        actaIngreso.refs,
      ),
    );

    // 7. Orden de trabajo para el mecánico: instrucciones, tarea y cronómetro.
    await avanzar(visita, "en_proceso", {
      operador_id: ids.mecanico,
      instrucciones: "Cambiar pastillas delanteras y probar frenado",
      garantia_dias: 90,
    });
    const tarea = await uno<string>(
      "select public.agregar_tarea_ot($1,$2,$3,$4,$5)::text as r",
      [ot, "Cambio de pastillas delanteras", null, ids.mecanico, 60],
    );
    await como("mecanico");
    await db.query(
      "select public.consumir_repuesto_ot($1,$2,$3,null,null,'1',null)",
      [randomUUID(), ot, reserva],
    );
    await db.query("select public.iniciar_tarea_ot($1)", [tarea]);
    await db.query("select public.terminar_tarea_ot($1)", [tarea]);
    await db.query(
      "select public.cambiar_estado_ot($1,'control_calidad',null)",
      [ot],
    );

    // 8. Control de calidad aprobado: la orden termina y la visita queda lista.
    await como("vendedor");
    await db.query(aprobarCalidadSql, [visita]);
    assert.equal(
      await uno<string>("select estado as r from public.visitas where id=$1", [
        visita,
      ]),
      "listo",
    );

    // 9. Venta desde la cotización aprobada y cobro al contado en caja.
    const venta = await uno<string>(
      "select public.convertir_cotizacion($1)::text as r",
      [cotizacion],
    );
    assert.ok(venta);
    const total = await uno<string>(
      "select total::text as r from public.ventas_taller where id=$1",
      [venta],
    );
    assert.equal(total, "230.00");
    await como("caja");
    await db.query(
      "select public.registrar_cobro_taller(gen_random_uuid(),$1,$2,'efectivo',null)",
      [venta, total],
    );

    // 10. Comprobante: la nota de venta interna siempre se puede imprimir; además se
    //     reserva la factura electrónica y se envía (ambiente de pruebas, respuesta simulada).
    await como("admin");
    const cpe = await uno<string>(
      "select public.preparar_cpe_venta($1,'pruebas','factura','F001',1,$2,$3,$4)::text as r",
      [
        venta,
        "Transportes Ficticios S.A.C.",
        "20123456786",
        "Av. Ficticia 123, Arequipa",
      ],
    );
    assert.ok(cpe);
    const datos = datosDocumentoVenta.parse(
      await uno("select public.documento_venta_erp($1) as r", [venta]),
    );
    const interna = ventaParaDocumento(datos, "nota");
    assert.match(interna.numeracion ?? "", /^NV01-\d{6}$/);
    const factura = ventaParaDocumento(datos, "factura", {
      establecimiento: "0000",
    });
    assert.deepEqual(revisarVenta("factura", factura), []);
    const comprobante = await uno<{
      serie: string;
      numero: number;
      fecha_emision: string;
    }>(
      "select jsonb_build_object('serie',serie,'numero',numero,'fecha_emision',fecha_emision) as r from public.cpe_ventas_erp where id=$1",
      [cpe],
    );
    assert.ok(comprobante);
    const payload = payloadEmision(
      { id: cpe!, tipo: "factura", ...comprobante },
      factura,
    );
    assert.equal(payload.tipo_de_comprobante, 1);
    assert.equal(payload.serie, "F001");
    assert.equal(payload.cliente_numero_de_documento, "20123456786");
    assert.equal(payload.total, "230.00");
    assert.equal(
      await uno<boolean>("select public.iniciar_envio_cpe($1) as r", [cpe]),
      true,
    );
    await db.exec("reset role; set role service_role");
    await db.query(
      "select public.registrar_respuesta_cpe($1,'aceptado','0',$2,'hash-ficticio',null,null,null,'simulado')",
      [cpe, "La Factura numero F001-1, ha sido aceptada"],
    );
    await db.exec("reset role");
    assert.equal(
      await uno<string>(
        "select estado as r from public.cpe_ventas_erp where id=$1",
        [cpe],
      ),
      "aceptado",
    );
    // La nota de venta interna y la factura aceptada, como en /sistema/ventas/[id]/pdf.
    await como("admin");
    const aceptada = datosDocumentoVenta.parse(
      await uno("select public.documento_venta_erp($1) as r", [venta]),
    );
    assert.equal(aceptada.cpe?.estado, "aceptado");
    const impresion = { nombreComercial: aceptada.emisor?.nombre_comercial };
    await documento(
      "3-nota-de-venta.pdf",
      await renderNota(ventaParaDocumento(aceptada, "nota"), "a4", impresion),
    );
    await documento(
      "4-factura.pdf",
      await renderFactura(
        ventaParaDocumento(aceptada, "factura", { establecimiento: "0000" }),
        "a4",
        impresion,
      ),
    );

    // 11. Entrega con el acta de salida: el cliente recibe conforme.
    await como("vendedor");
    await avanzar(visita, "entregado", {
      kilometraje: 45215,
      ...acta("salida", {
        revision_pintura: "danado",
        detalle: "Mismo rayón leve del ingreso; frenos probados",
        llaves: "2",
        firmante_nombre: "Representante ficticio",
        firmante_documento: "45678912",
        firmante_calidad: "representante",
        conforme: "si",
      }),
    });
    assert.deepEqual(
      await filas(
        "select tipo, kilometraje, (revision->>'llaves')::int as llaves, conforme from public.actas where visita_id=$1 order by tipo",
        [visita],
      ),
      [
        { tipo: "ingreso", kilometraje: 45210, llaves: 2, conforme: null },
        { tipo: "salida", kilometraje: 45215, llaves: 2, conforme: true },
      ],
    );
    // El acta de salida lista lo vendido y cita la venta y el comprobante (los datos del
    // comprobante solo los ven administración y caja: se imprime como administrador).
    await como("admin");
    const actaSalida = await datosActa("salida");
    const entregada = datosDocumentoVenta.parse(
      await uno("select public.documento_venta_erp($1) as r", [venta]),
    );
    assert.ok(coincideDetalle(actaSalida.datos, entregada));
    const lineas = lineasConformidad(entregada);
    assert.deepEqual(
      lineas?.map((l) => [l.cantidad, l.unidad]),
      [
        [1, "SERV"],
        [1, "UND"],
      ],
    );
    const c = entregada.cpe;
    assert.ok(c && lineas);
    assert.equal(actaSalida.refs.cotizacion, cotizacionPdf.referencia);
    await documento(
      "5-acta-de-salida.pdf",
      await renderActaCompacta(actaSalida.datos, "salida", logo, {
        ...actaSalida.refs,
        venta: ventaParaDocumento(entregada, "nota").numeracion ?? undefined,
        lineas,
        comprobante: `${c.serie}-${c.numero} (${c.estado}, ${c.ambiente})`,
      }),
    );

    // 12. Historial y seguimiento: la visita queda en el historial del vehículo, la línea
    //     de tiempo de la orden registra cada paso y el cliente ve el estado en su enlace.
    assert.deepEqual(
      await filas(
        "select estado, kilometraje from public.visitas where vehiculo_id=$1",
        [vehiculo],
      ),
      [{ estado: "entregado", kilometraje: 45210 }],
    );
    assert.equal(
      await uno<number>(
        "select kilometraje as r from public.vehiculos where id=$1",
        [vehiculo],
      ),
      45215,
    );
    const eventos = (
      await filas<{ tipo: string }>(
        "select tipo from public.ot_eventos where orden_id=$1 order by registrado, secuencia",
        [ot],
      )
    ).map((e) => e.tipo);
    assert.equal(eventos[0], "apertura");
    for (const paso of ["acta", "asignacion", "nota", "cotizacion", "cobro"])
      assert.ok(eventos.includes(paso), `falta «${paso}» en ${eventos}`);
    assert.equal(eventos.at(-1), "estado");
    await db.exec("reset role; set role service_role");
    const portal = await uno<{
      estado: string;
      placa: string;
      linea: { tipo: string; estado: string | null; acta: string | null }[];
    }>("select public.ver_orden_publica($1,'198.51.100.7') as r", [huella]);
    await db.exec("reset role");
    assert.equal(portal?.estado, "entregado");
    assert.equal(portal?.placa, "RUT123");
    assert.deepEqual(
      portal?.linea.filter((l) => l.tipo === "estado").map((l) => l.estado),
      [
        "en_diagnostico",
        "esperando_aprobacion",
        "en_reparacion",
        "control_calidad",
        "terminado",
        "entregado",
      ],
    );
    assert.deepEqual(
      portal?.linea.filter((l) => l.tipo === "acta").map((l) => l.acta),
      ["ingreso", "salida"],
    );
  } finally {
    await db.close();
  }
});
