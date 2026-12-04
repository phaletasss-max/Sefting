import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { revisionDe, etiquetaCalidad, type DatosActaVisita } from "./actas.ts";
import { describirDano } from "./danos-vehiculo.ts";
import type { ReferenciasActa } from "./acta-comercial.ts";
const vino = rgb(0.49, 0.07, 0.16),
  tinta = rgb(0.12, 0.14, 0.17),
  gris = rgb(0.4, 0.4, 0.4),
  fondo = rgb(0.95, 0.95, 0.95);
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
) {
  if (!d.empresa?.nombre || !/^\d{11}$/.test(d.empresa.ruc))
    throw new Error("Faltan los datos de empresa.");
  const doc = await PDFDocument.create(),
    normal = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold),
    img = await doc.embedPng(logo);
  const titulo =
    tipo === "ingreso"
      ? "ACTA DE INGRESO DE VEHÍCULO"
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
    const esc = Math.min(110 / img.width, 48 / img.height);
    p.drawImage(img, {
      x: m,
      y: y - img.height * esc,
      width: img.width * esc,
      height: img.height * esc,
    });
    let yy = y - 12;
    for (const l of envolver(d.empresa!.nombre, bold, 11, util - 125)) {
      texto(l, m + 125, yy, 11, bold, vino);
      yy -= 14;
    }
    texto("RUC: " + d.empresa!.ruc, m + 125, yy, 10, bold);
    y = Math.min(y - 61, yy - 17);
    p.drawLine({
      start: { x: m, y },
      end: { x: w - m, y },
      color: vino,
      thickness: 1.5,
    });
    y -= 22;
    texto(titulo, m, y, 14, bold, vino);
    y -= 23;
  }
  function reservar(n: number) {
    if (y - n >= m + 22) return;
    p = doc.addPage([w, h]);
    y = h - m;
    header();
  }
  function parrafo(s: string, t = 10, f = normal) {
    for (const l of envolver(s, f, t, util)) {
      reservar(t + 5);
      texto(l, m, y - t, t, f);
      y -= t + 5;
    }
    y -= 3;
  }
  function seccion(s: string) {
    reservar(34);
    p.drawRectangle({ x: m, y: y - 20, width: util, height: 20, color: fondo });
    texto(s, m + 5, y - 14, 10, bold, vino);
    y -= 26;
  }
  const dato = (s: string | null | undefined) =>
    plantilla ? "________________" : s || "No registrado";
  header();
  parrafo("N.° de acta / referencia interna: " + dato(ref.acta), 9);
  parrafo("N.° de servicio / visita: " + dato(d.visita.id), 9);
  parrafo("Orden de trabajo / referencia: " + dato(ref.orden), 9);
  parrafo("Cotización / referencia: " + dato(ref.cotizacion), 9);
  parrafo("Cliente / usuario: " + dato(d.cliente.nombre), 10, bold);
  parrafo(
    "DNI / RUC: " +
      dato(d.cliente.documento) +
      " | Teléfono: " +
      dato(d.cliente.telefono),
    9,
  );
  parrafo(
    "Vehículo: " +
      dato(
        [d.vehiculo.placa, d.vehiculo.marca, d.vehiculo.modelo, d.vehiculo.anio]
          .filter(Boolean)
          .join(" / "),
      ),
    10,
    bold,
  );
  if (tipo === "ingreso") {
    parrafo("Fecha y hora de ingreso: " + fecha(a?.registrada), 10);
    parrafo(
      "Kilometraje: " +
        (a ? a.kilometraje + " km" : "________ km") +
        " | Combustible: " +
        dato(a?.combustible) +
        " | Llaves recibidas: " +
        (rev?.llaves ?? "_____"),
      10,
    );
    seccion("Estado del vehículo - inspección visual");
    const hayObs = !!(
      rev &&
      (rev.detalle.trim() ||
        rev.danos?.length ||
        Object.values(rev.items).some((v) => v !== "bien"))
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
      parrafo(
        "________________________________________________________________________",
      );
      parrafo(
        "________________________________________________________________________",
      );
    } else if (rev) {
      if (rev.detalle) parrafo(rev.detalle);
      for (const x of rev.danos ?? []) parrafo(describirDano(x), 9);
      if (rev.objetos) parrafo("Objetos o documentos: " + rev.objetos, 9);
    }
    seccion("Manifestación del cliente / solicitud breve");
    parrafo(
      plantilla
        ? "________________________________________________________________________"
        : dato(a?.observaciones),
    );
    seccion("Cotización vinculada");
    parrafo(
      plantilla
        ? "N.° __________  [ ] Aprobada   [ ] Pendiente"
        : d.cotizacion
          ? d.cotizacion.rechazada
            ? "Cotización rechazada (estado actual)."
            : ["aprobado", "en_proceso", "listo", "entregado"].includes(
                  d.visita.estado,
                )
              ? "Cotización aprobada (estado actual, no acredita aprobación previa al ingreso)."
              : "Cotización registrada (estado actual)."
          : "Sin cotización registrada.",
      9,
    );
    if (!plantilla && d.cotizacion) parrafo(d.cotizacion.descripcion, 9);
    parrafo(
      "Se deja constancia de la recepción física y del estado visible registrado. La recepción por sí sola no autoriza reparaciones.",
      9,
    );
  } else {
    parrafo(
      "Fecha y hora de inicio / ingreso: " +
        fecha(ingreso?.registrada ?? (plantilla ? null : d.visita.ingreso)),
      10,
    );
    parrafo("Fecha y hora de entrega: " + fecha(a?.registrada), 10);
    parrafo(
      "Kilometraje de salida: " +
        (a ? a.kilometraje + " km" : "________ km") +
        " | Llaves devueltas: " +
        (rev?.llaves ?? "_____"),
      10,
    );
    if (!plantilla) {
      parrafo("Venta: " + dato(ref.venta), 9);
      if (ref.comprobante) parrafo("Comprobante: " + ref.comprobante, 9);
    }
    seccion("Servicios realizados y repuestos entregados");
    function cabTabla() {
      reservar(42);
      p.drawRectangle({
        x: m,
        y: y - 21,
        width: util,
        height: 21,
        color: fondo,
      });
      texto("CANT.", m + 6, y - 14, 9, bold);
      texto("UNID.", m + 67, y - 14, 9, bold);
      texto("DESCRIPCIÓN", m + 125, y - 14, 9, bold);
      y -= 23;
    }
    cabTabla();
    const lineas = plantilla
      ? Array.from({ length: 6 }, () => ({
          cantidad: 0,
          unidad: "",
          descripcion: "",
        }))
      : (ref.lineas ?? []);
    for (const l of lineas) {
      const partes = envolver(l.descripcion, normal, 9, util - 133);
      const filas = partes.length ? partes : [""];
      let primero = true;
      for (const fila of filas) {
        if (y - 18 < m + 22) {
          reservar(18);
          cabTabla();
        }
        if (primero) {
          texto(plantilla ? "" : String(l.cantidad), m + 6, y - 11, 9);
          texto(l.unidad, m + 67, y - 11, 9);
          primero = false;
        }
        texto(fila, m + 125, y - 11, 9);
        y -= 15;
      }
      p.drawLine({
        start: { x: m, y },
        end: { x: w - m, y },
        color: gris,
        thickness: 0.4,
      });
    }
    if (!plantilla && !lineas.length)
      parrafo(
        "No consta una venta vigente con líneas verificadas; no se certifican trabajos facturados.",
        9,
      );
    if (a?.observaciones) {
      seccion("Observaciones de salida / recomendaciones registradas");
      parrafo(a.observaciones, 9);
    } else if (plantilla) {
      seccion("Recomendaciones");
      parrafo(
        "________________________________________________________________________",
      );
    }
    seccion("Constancia de entrega y recepción final");
    parrafo(
      "Se deja constancia de la devolución física del vehículo en la fecha y hora indicadas, con las llaves registradas, y de la comunicación del detalle consignado. La firma no implica renuncia a reclamar.",
      9,
    );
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
  reservar(105);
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
  reservar(57);
  y -= 31;
  for (const x of [m, m + util / 2 + 12])
    p.drawLine({
      start: { x, y },
      end: { x: x + util / 2 - 24, y },
      color: gris,
      thickness: 0.7,
    });
  texto("Firma del cliente / receptor", m, y - 14, 9);
  texto("Firma del responsable SEFTING", m + util / 2 + 12, y - 14, 9);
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
