import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import {
  revisionDe,
  etiquetaCalidad,
  puntosConObservacion,
  puntosDe,
  textoPiezaRetirada,
  type DatosActaVisita,
} from "./actas.ts";
import { describirDano, type DanoVehiculo } from "./danos-vehiculo.ts";
import {
  altoDiagramaDanos,
  anchoDiagramaDanos,
  dibujarDiagramaDanos,
  numeroZona,
} from "./diagrama-danos-pdf.ts";
import {
  esRecepcionPreliminar,
  textoConstancia,
  textoCotizacionIngreso,
  type ReferenciasActa,
} from "./acta-comercial.ts";
import { marcaAguaEmpresa } from "./marca-agua-pdf.ts";
import {
  anexoFotografico,
  dibujarFirma,
  evidenciaVacia,
  incrustarFirmas,
  type EvidenciaPdf,
} from "./evidencias-pdf.ts";
const vino = rgb(0.49, 0.07, 0.16),
  tinta = rgb(0.12, 0.14, 0.17),
  gris = rgb(0.4, 0.4, 0.4),
  fondo = rgb(0.96, 0.96, 0.96),
  borde = rgb(0.83, 0.84, 0.85),
  blanco = rgb(1, 1, 1);
const w = 595.28,
  h = 841.89,
  m = 40,
  util = w - 2 * m;
const fecha = (s?: string | null) =>
  s
    ? new Intl.DateTimeFormat("es-PE", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "America/Lima",
      }).format(new Date(s))
    : "________________";
function limpio(s: string, f: PDFFont) {
  return [...s.replace(/\s+/g, " ")]
    .map((c) => {
      try {
        f.encodeText(c);
        return c;
      } catch {
        return "?";
      }
    })
    .join("");
}
function envolver(s: string, f: PDFFont, t: number, ancho: number) {
  const filas: string[] = [];
  let a = "";
  for (const c of limpio(s, f)) {
    if (a && f.widthOfTextAtSize(a + c, t) > ancho) {
      const i = a.lastIndexOf(" ");
      if (i > 0) {
        filas.push(a.slice(0, i));
        a = a.slice(i + 1) + c;
      } else {
        filas.push(a);
        a = c;
      }
    } else a += c;
  }
  if (a.trim()) filas.push(a.trim());
  return filas;
}
export async function renderActaCompacta(
  d: DatosActaVisita,
  tipo: "ingreso" | "salida",
  logo: Uint8Array,
  ref: ReferenciasActa = {},
  plantilla = false,
  evidencia: EvidenciaPdf = evidenciaVacia,
) {
  if (!d.empresa?.nombre || !/^\d{11}$/.test(d.empresa.ruc))
    throw new Error("Faltan los datos de empresa.");
  const doc = await PDFDocument.create(),
    normal = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold),
    img = await doc.embedPng(logo),
    firmas = plantilla ? {} : await incrustarFirmas(doc, evidencia);
  // Antes de registrar la revisión, el documento de ingreso es solo la recepción preliminar.
  const preliminar = tipo === "ingreso" && esRecepcionPreliminar(d, plantilla);
  const titulo =
    tipo === "ingreso"
      ? preliminar
        ? "RECEPCIÓN PRELIMINAR DE VEHÍCULO"
        : "ACTA DE INGRESO DE VEHÍCULO"
      : "ACTA DE CONFORMIDAD DE SERVICIOS";
  doc.setTitle(titulo);
  const a = d.actas.find((x) => x.tipo === tipo),
    ingreso = d.actas.find((x) => x.tipo === "ingreso"),
    rev = a ? revisionDe(a.revision) : null;
  let p = doc.addPage([w, h]),
    y = h - m;
  function texto(
    s: string,
    x: number,
    yy: number,
    t = 10,
    f = normal,
    c = tinta,
  ) {
    p.drawText(limpio(s, f), { x, y: yy, size: t, font: f, color: c });
  }
  function header() {
    marcaAguaEmpresa(p, img);
    const esc = Math.min(145 / img.width, 40 / img.height);
    p.drawImage(img, {
      x: m,
      y: y - img.height * esc,
      width: img.width * esc,
      height: img.height * esc,
    });
    let yy = y - 12;
    for (const l of envolver(d.empresa!.nombre, bold, 11, util - 65)) {
      texto(l, m + 65, yy, 11, bold, vino);
      yy -= 14;
    }
    texto("RUC: " + d.empresa!.ruc, m + 65, yy, 10, bold);
    y = Math.min(y - 48, yy - 17);
    p.drawLine({
      start: { x: m, y },
      end: { x: w - m, y },
      color: vino,
      thickness: 1.5,
    });
    y -= 18;
    texto(
      titulo,
      m + (util - bold.widthOfTextAtSize(titulo, 15)) / 2,
      y,
      15,
      bold,
      vino,
    );
    y -= 15;
    const subtitulo =
      tipo === "ingreso"
        ? "Recepción del vehículo"
        : "Entrega y recepción final";
    texto(
      subtitulo,
      m + (util - normal.widthOfTextAtSize(subtitulo, 9)) / 2,
      y,
      9,
      normal,
      gris,
    );
    y -= 13;
  }
  function reservar(n: number) {
    if (y - n >= m + 22) return;
    p = doc.addPage([w, h]);
    y = h - m;
    header();
  }
  /** Mientras el texto corre junto al diagrama de daños, usa la columna izquierda. */
  let columna: { hasta: number; pagina: typeof p } | null = null;
  const anchoTexto = () =>
    columna && columna.pagina === p && y > columna.hasta
      ? util - anchoDiagramaDanos - 14
      : util;
  function parrafo(s: string, t = 10, f = normal) {
    for (const l of envolver(s, f, t, anchoTexto())) {
      reservar(t + 3);
      texto(l, m, y - t, t, f);
      y -= t + 3;
    }
    y -= 2;
  }
  function seccion(s: string) {
    reservar(27);
    p.drawRectangle({ x: m, y: y - 17, width: util, height: 17, color: fondo });
    texto(s, m + 5, y - 12, 9.5, bold, vino);
    y -= 21;
  }
  function renglones(n: number) {
    for (let i = 0; i < n; i++) {
      reservar(21);
      y -= 17;
      p.drawLine({
        start: { x: m, y },
        end: { x: m + anchoTexto(), y },
        thickness: 0.5,
        color: borde,
      });
      y -= 4;
    }
  }
  const dato = (s: string | null | undefined) =>
    plantilla ? "________________" : s || "No registrado";
  // Los UUID se mantienen completos para poder localizar los registros.
  // No son números correlativos y no se presentan como tales.
  function ficha(campos: [string, string][], columnas = 2) {
    const ancho = util / columnas;
    for (let i = 0; i < campos.length; i += columnas) {
      const grupo = campos.slice(i, i + columnas).map(([etiqueta, valor]) => ({
        etiqueta,
        filas: envolver(valor, normal, 9, ancho - 16),
      }));
      const alto =
        13 +
        Math.max(1, ...grupo.map((g) => g.filas.length)) * 11 +
        (plantilla && tipo === "ingreso" ? 7 : 0);
      reservar(alto);
      grupo.forEach((g, j) => {
        const x = m + j * ancho;
        p.drawRectangle({
          x,
          y: y - alto,
          width: ancho,
          height: alto,
          borderColor: borde,
          borderWidth: 0.55,
        });
        texto(g.etiqueta, x + 8, y - 9, 7.6, bold, gris);
        g.filas.forEach((l, k) => texto(l, x + 8, y - 19 - k * 11, 9));
      });
      y -= alto;
    }
    y -= 4;
  }
  /** Silueta del vehículo con las zonas dañadas (numeradas como en la lista). */
  function diagrama(danos: DanoVehiculo[]) {
    reservar(altoDiagramaDanos + 4);
    dibujarDiagramaDanos(
      p,
      normal,
      m + util - anchoDiagramaDanos,
      y,
      danos,
      plantilla,
    );
    columna = { hasta: y - altoDiagramaDanos - 4, pagina: p };
  }
  /** Tras el texto junto al diagrama, continúa debajo de él. */
  function cerrarDiagrama() {
    if (columna?.pagina === p) y = Math.min(y, columna.hasta);
    columna = null;
  }
  /** Lista de control (los puntos con daño o faltante), daños por zona y objetos. */
  function estadoVehiculo(titulo: string, lineasPlantilla: number) {
    seccion(titulo);
    // La plantilla de salida no lleva diagrama para caber en una hoja (la detallada sí).
    if (plantilla) {
      if (tipo === "ingreso") diagrama([]);
    } else if (rev?.danos?.length) diagrama(rev.danos);
    const puntos = rev ? puntosConObservacion(rev) : [];
    const hayObs = !!(
      rev &&
      (rev.detalle.trim() || rev.danos?.length || puntos.length)
    );
    parrafo(
      plantilla
        ? "[ ] Sin observaciones   [ ] Con observaciones   [ ] No verificado"
        : !rev
          ? "No verificado"
          : hayObs
            ? "Con observaciones"
            : "Sin observaciones registradas",
      10,
      bold,
    );
    if (plantilla) {
      renglones(lineasPlantilla);
      cerrarDiagrama();
      return;
    }
    if (!rev) return;
    parrafo(
      "Lista de control (" +
        puntosDe(rev).length +
        " puntos): " +
        (puntos.length
          ? puntos.join("; ") + ". Los demás puntos, bien."
          : "todos los puntos en buen estado."),
      9,
    );
    if (rev.detalle) parrafo(rev.detalle, 9);
    for (const x of rev.danos ?? [])
      parrafo(numeroZona(x.zona) + ". " + describirDano(x), 9);
    if (rev.objetos) parrafo("Objetos o documentos: " + rev.objetos, 9);
    cerrarDiagrama();
  }
  header();
  ficha([
    [plantilla ? "N.° de acta" : "Referencia del acta", dato(ref.acta)],
    [
      plantilla ? "N.° de servicio" : "Referencia del servicio",
      dato(d.visita.id),
    ],
    ["N.° de orden de trabajo", dato(ref.orden)],
    [
      plantilla ? "N.° de cotización" : "Referencia de cotización",
      dato(ref.cotizacion),
    ],
  ]);
  ficha([
    ["Cliente / usuario", dato(d.cliente.nombre)],
    ["DNI / RUC", dato(d.cliente.documento)],
    [
      "Vehículo",
      dato(
        [d.vehiculo.placa, d.vehiculo.marca, d.vehiculo.modelo, d.vehiculo.anio]
          .filter(Boolean)
          .join(" / "),
      ),
    ],
    ["Teléfono", dato(d.cliente.telefono)],
  ]);
  // Texto de estado actual cuando no consta la aprobación de la cotización.
  const textoCotizacionActual = () =>
    d.cotizacion
      ? d.cotizacion.rechazada
        ? "Cotización rechazada (estado actual)."
        : ["aprobado", "en_proceso", "listo", "entregado"].includes(
              d.visita.estado,
            )
          ? "Cotización aprobada (estado actual, no acredita aprobación previa al ingreso)."
          : "Cotización registrada (estado actual)."
      : ref.cotizacion
        ? // Sin cotización anterior, la referencia es la cotización aprobada de la visita.
          "Cotización aprobada " +
          ref.cotizacion +
          " (estado actual, no acredita aprobación previa al ingreso)."
        : "Sin cotización registrada.";
  if (tipo === "ingreso") {
    ficha([
      ["Recepción del vehículo", fecha(a?.registrada)],
      [
        "Emisión del acta",
        plantilla
          ? fecha(null)
          : preliminar
            ? "Pendiente: requiere la autorización del cliente"
            : ref.revisadaEn
              ? fecha(ref.revisadaEn)
              : "No registrada (acta anterior)",
      ],
      ["Kilometraje", a ? a.kilometraje + " km" : "________ km"],
      ["Combustible", dato(a?.combustible)],
      ["Llaves recibidas", rev?.llaves == null ? "_____" : String(rev.llaves)],
    ]);
    estadoVehiculo("Estado del vehículo - inspección visual", 3);
    seccion("Manifestación del cliente / solicitud breve");
    // El motivo y las fallas que se registraron al ingresar la orden, como en el acta detallada.
    const motivo = d.orden?.motivo_ingreso?.trim();
    const fallas = d.orden?.problemas_reportados?.trim();
    if (plantilla) renglones(2);
    else {
      if (motivo) parrafo(motivo);
      if (fallas) parrafo("Reporta el cliente: " + fallas, 9);
      if (a?.observaciones?.trim() || (!motivo && !fallas))
        parrafo(dato(a?.observaciones));
    }
    seccion("Cotización vinculada");
    parrafo(
      plantilla
        ? "N.° __________  [ ] Aprobada   [ ] Pendiente"
        : (textoCotizacionIngreso(d, ref) ?? textoCotizacionActual()),
      9,
    );
    if (plantilla) {
      parrafo("Trabajos autorizados / referencia al detalle:", 9, bold);
      renglones(2);
    } else if (d.cotizacion) parrafo(d.cotizacion.descripcion, 9);
    if (preliminar)
      parrafo(
        "Esta constancia registra la recepción preliminar para diagnóstico. No es el acta de ingreso: el acta se emite al registrar la revisión del vehículo, una vez autorizados los trabajos.",
        9,
        bold,
      );
    parrafo(
      "Se deja constancia de la recepción física y del estado visible registrado. La recepción por sí sola no autoriza reparaciones.",
      9,
    );
  } else {
    ficha([
      [
        "Fecha y hora de ingreso",
        fecha(ingreso?.registrada ?? (plantilla ? null : d.visita.ingreso)),
      ],
      ["Fecha y hora de entrega", fecha(a?.registrada)],
      ["Kilometraje de salida", a ? a.kilometraje + " km" : "________ km"],
      ["Llaves devueltas", rev?.llaves == null ? "_____" : String(rev.llaves)],
    ]);
    ficha([
      ["Venta / nota interna", dato(ref.venta)],
      ["Comprobante", dato(ref.comprobante)],
    ]);
    estadoVehiculo("Estado del vehículo al entregar", 1);
    seccion("Servicios realizados y repuestos entregados");
    const columnas = [57, 53, util - 110];
    function cabTabla() {
      reservar(40);
      p.drawRectangle({
        x: m,
        y: y - 20,
        width: util,
        height: 20,
        color: vino,
      });
      ["CANT.", "UNID.", "DESCRIPCIÓN"].forEach((t, i) =>
        texto(
          t,
          m + (i === 0 ? 8 : i === 1 ? columnas[0] + 8 : 118),
          y - 13,
          8.5,
          bold,
          blanco,
        ),
      );
      y -= 20;
    }
    cabTabla();
    const lineas = plantilla
      ? Array.from({ length: 6 }, () => ({
          cantidad: 0,
          unidad: "",
          descripcion: "",
        }))
      : (ref.lineas ?? []);
    for (const [i, l] of lineas.entries()) {
      const filas = envolver(l.descripcion, normal, 9, columnas[2] - 14);
      if (!filas.length) filas.push("");
      // Una línea larga continúa en la siguiente hoja con encabezado repetido.
      let inicio = 0;
      while (inicio < filas.length) {
        if (y - 18 < m + 22) {
          reservar(18);
          cabTabla();
        }
        const capacidad = Math.max(1, Math.floor((y - m - 22 - 6) / 12));
        const parte = filas.slice(inicio, inicio + capacidad);
        const alto = Math.max(16, parte.length * 11 + 5);
        if (y - alto < m + 22) {
          reservar(alto);
          cabTabla();
          continue;
        }
        let x = m;
        columnas.forEach((ancho) => {
          p.drawRectangle({
            x,
            y: y - alto,
            width: ancho,
            height: alto,
            color: i % 2 ? fondo : blanco,
            borderColor: borde,
            borderWidth: 0.5,
          });
          x += ancho;
        });
        if (inicio === 0) {
          texto(plantilla ? "" : String(l.cantidad), m + 8, y - 11, 9);
          texto(l.unidad, m + columnas[0] + 8, y - 11, 8.5);
        }
        parte.forEach((f, j) => texto(f, m + 118, y - 11 - j * 11, 9));
        y -= alto;
        inicio += parte.length;
      }
    }
    y -= 8;
    if (!plantilla && ref.aviso) parrafo(ref.aviso, 9, bold);
    if (!plantilla && !lineas.length)
      parrafo(
        "No consta una venta vigente con líneas verificadas; no se certifican trabajos facturados.",
        9,
      );
    if (!plantilla && d.piezas_retiradas?.length) {
      seccion("Piezas retiradas");
      for (const p of d.piezas_retiradas)
        parrafo("• " + textoPiezaRetirada(p), 9);
    }
    seccion("Recomendaciones y observaciones de salida");
    if (a?.observaciones) {
      parrafo(a.observaciones, 9);
    } else if (plantilla) {
      renglones(1);
    } else parrafo("Sin recomendaciones registradas.", 9);
    seccion("Constancia de entrega y recepción final");
    for (const texto of textoConstancia(d, ref, plantilla)) parrafo(texto, 9);
    parrafo(
      plantilla
        ? "[ ] Recibe conforme   [ ] Recibe con observaciones"
        : a?.conforme === true
          ? "Cliente: recibe conforme."
          : a?.conforme === false
            ? "Cliente: recibe con observaciones."
            : "Conformidad no registrada.",
      10,
      bold,
    );
    if (a?.observacion_cliente)
      parrafo("Observación del cliente: " + a.observacion_cliente, 9);
  }
  reservar(97);
  const quien =
    tipo === "salida" ? "Persona que recibe" : "Persona que entrega";
  parrafo(quien + ": " + dato(a?.firmante_nombre), 9, bold);
  parrafo(
    "Documento: " +
      dato(a?.firmante_documento) +
      " | Calidad: " +
      dato(a?.firmante_calidad ? etiquetaCalidad[a.firmante_calidad] : null),
    9,
  );
  parrafo("Responsable SEFTING: " + dato(a?.registrada_por), 9);
  if (plantilla) parrafo("Fecha de firma: ____ / ____ / ______", 9);
  // Con firma en pantalla, el espacio sobre la línea crece para la imagen.
  const conFirma = !!(firmas.cliente || firmas.taller);
  reservar(conFirma ? 62 : 48);
  y -= conFirma ? 37 : 25;
  const firmasLinea = [firmas.cliente, firmas.taller];
  firmasLinea.forEach((f, i) => {
    if (f)
      dibujarFirma(
        p,
        normal,
        f,
        i ? m + util / 2 + 12 : m,
        y,
        util / 2 - 24,
        34,
        {
          y: y - 24,
          tamano: 6.5,
        },
      );
  });
  for (const x of [m, m + util / 2 + 12])
    p.drawLine({
      start: { x, y },
      end: { x: x + util / 2 - 24, y },
      color: gris,
      thickness: 0.7,
    });
  texto("Firma del cliente / receptor", m, y - 14, 9);
  texto("Firma del responsable SEFTING", m + util / 2 + 12, y - 14, 9);
  if (!plantilla && evidencia.fotos?.length)
    await anexoFotografico(
      doc,
      normal,
      bold,
      evidencia.fotos,
      tipo,
      d.vehiculo.placa,
    );
  const paginas = doc.getPages();
  paginas.forEach((pag, i) =>
    pag.drawText(
      (plantilla
        ? "Plantilla manual"
        : "Documento generado desde registros vigentes") +
        " | Página " +
        (i + 1) +
        " de " +
        paginas.length,
      { x: m, y: 24, size: 8, font: normal, color: gris },
    ),
  );
  return doc.save();
}
