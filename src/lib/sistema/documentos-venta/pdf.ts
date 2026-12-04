import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFPage,
  type PDFFont,
  type RGB,
} from "pdf-lib";
import {
  codigoProductoImpresion,
  fechaLocal,
  formaPagoImpresion,
  importeEnLetras,
  importesImpresion,
  mediosPago,
  requiereDocumentoBoleta,
  resumen,
  revisarVenta,
  soles,
  type TipoVenta,
  type Venta,
} from "./modelo.ts";
import { prepararLogo, type FuenteLogo } from "./logo.ts";

export type FormatoImpresion = "a4" | "ticket";
export type OpcionesImpresion = FuenteLogo & {
  anchoLogo?: number;
  nombreComercial?: string;
  codigoSunatPredeterminado?: string;
};

const ink = rgb(0.12, 0.13, 0.15),
  muted = rgb(0.32, 0.34, 0.37),
  rule = rgb(0.79, 0.81, 0.83);
const grey = rgb(0.94, 0.95, 0.96),
  wine = rgb(0.39, 0.14, 0.23),
  slate = rgb(0.15, 0.26, 0.33);
const mm = 72 / 25.4;
const titulos = {
  nota: "NOTA DE VENTA INTERNA",
  boleta: "BOLETA DE VENTA ELECTRÓNICA",
  factura: "FACTURA ELECTRÓNICA",
};
const noValido = "DOCUMENTO INTERNO - NO VALIDO COMO COMPROBANTE DE PAGO";
const consulta = "https://ww3.sunat.gob.pe/ol-ti-itconsvalicpe/ConsValiCpe.htm";

function printable(value: string, font: PDFFont) {
  return [...value.replace(/−/g, "-").replace(/\s+/g, " ")]
    .map((char) => {
      try {
        font.encodeText(char);
        return char;
      } catch {
        return "?";
      }
    })
    .join("");
}

function wrap(value: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const ch of printable(value, font)) {
    if (line && font.widthOfTextAtSize(line + ch, size) > width) {
      const split = line.lastIndexOf(" ");
      lines.push((split > 0 ? line.slice(0, split) : line).trimEnd());
      line = ((split > 0 ? line.slice(split + 1) : "") + ch).trimStart();
    } else line += ch;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

const fechaImpresa = (dia: string) => dia.split("-").reverse().join("/");
const valorUnitario = (total: number, cantidad: number) =>
  (total / 100 / cantidad).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 12,
    useGrouping: false,
  });

type Posicion = "left" | "right" | "center";
type Texto = {
  lines: string[];
  font: PDFFont;
  size: number;
  lineHeight: number;
  color: RGB;
  align: Posicion;
};
type Bloque = {
  alto: number;
  draw: (page: PDFPage, top: number) => void;
  partida?: boolean;
};

async function imprimir(
  tipo: TipoVenta,
  venta: Venta,
  formato: FormatoImpresion,
  config: Uint8Array | OpcionesImpresion = {},
) {
  const opts = config instanceof Uint8Array ? { logo: config } : config;
  const ticket = formato === "ticket";
  const W = ticket ? 80 * mm : 595.28;
  const margin = ticket ? 5 * mm : 39;
  const ancho = W - 2 * margin;
  const cuerpo = ticket ? 8.7 : 9.8;
  const small = ticket ? 7.5 : 8;
  const acento = tipo === "nota" ? wine : slate;
  const doc = await PDFDocument.create();
  doc.setTitle(titulos[tipo]);
  doc.setAuthor("Sefting");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const png = await prepararLogo(opts, ticket);
  const logo = png ? await doc.embedPng(png) : null;

  function texto(
    value: string,
    width: number,
    style: {
      size?: number;
      bold?: boolean;
      color?: RGB;
      align?: Posicion;
    } = {},
  ): Texto {
    const font = style.bold ? bold : regular;
    const size = style.size ?? cuerpo;
    return {
      lines: wrap(value, font, size, width),
      font,
      size,
      lineHeight: size + 2.7,
      color: style.color ?? ink,
      align: style.align ?? "left",
    };
  }
  const altoTexto = (t: Texto) => t.lines.length * t.lineHeight;
  function drawTexto(
    page: PDFPage,
    t: Texto,
    x: number,
    top: number,
    width: number,
  ) {
    t.lines.forEach((line, i) => {
      const len = t.font.widthOfTextAtSize(line, t.size);
      const dx =
        t.align === "right"
          ? width - len
          : t.align === "center"
            ? (width - len) / 2
            : 0;
      page.drawText(line, {
        x: x + dx,
        y: top - t.size - i * t.lineHeight,
        font: t.font,
        size: t.size,
        color: t.color,
      });
    });
    return top - altoTexto(t);
  }
  const stacked = (values: Texto[]) =>
    values.reduce((sum, t) => sum + altoTexto(t), 0);

  const boxWidth = ticket ? ancho : ancho * 0.415;
  const brandWidth = ticket ? ancho : ancho - boxWidth - 19;
  const ident =
    venta.numeracion ??
    (tipo === "nota" ? "Serie pendiente" : "Sin serie fiscal asignada");
  const label =
    tipo === "nota" ? noValido : "BORRADOR · SIN VALIDEZ TRIBUTARIA";
  const badge =
    venta.estado === "muestra"
      ? "MUESTRA · DATOS DE DEMOSTRACIÓN"
      : venta.estado === "descartado"
        ? "PREPARACIÓN DESCARTADA"
        : "";
  const textsBox = [
    texto("RUC " + venta.emisor.ruc, boxWidth - 20, {
      size: ticket ? 9 : 10,
      bold: true,
      align: "center",
      color: acento,
    }),
    texto(titulos[tipo], boxWidth - 20, {
      size: ticket ? 9 : 11,
      bold: true,
      align: "center",
      color: acento,
    }),
    texto(ident, boxWidth - 20, {
      size: venta.numeracion ? (ticket ? 15 : 21) : ticket ? 10 : 12,
      bold: true,
      align: "center",
    }),
    texto(label, boxWidth - 20, {
      size: ticket ? 7.2 : 7.6,
      bold: true,
      align: "center",
      color: acento,
    }),
    ...(badge
      ? [
          texto(badge, boxWidth - 20, {
            size: small,
            align: "center",
            color: muted,
          }),
        ]
      : []),
  ];
  const boxHeight = stacked(textsBox) + 25;
  const comercial = opts.nombreComercial?.trim();
  const brandOpts = { align: ticket ? ("center" as const) : ("left" as const) };
  const printLogo = logo?.scaleToFit(
    ticket
      ? Math.min(35 * mm, Math.max(30 * mm, opts.anchoLogo ?? 33 * mm))
      : Math.min(brandWidth, Math.max(24, opts.anchoLogo ?? 120)),
    (ticket ? 35 : 18) * mm,
  );
  const brand = [
    ...(!logo
      ? [
          texto(comercial || venta.emisor.nombre, brandWidth, {
            ...brandOpts,
            size: ticket ? 12 : 17,
            bold: true,
            color: acento,
          }),
        ]
      : []),
    ...(logo || (comercial && comercial !== venta.emisor.nombre)
      ? [texto(venta.emisor.nombre, brandWidth, { ...brandOpts, bold: true })]
      : []),
    texto(venta.emisor.direccion, brandWidth, { ...brandOpts, color: muted }),
    texto(
      [venta.emisor.telefono, venta.emisor.correo].filter(Boolean).join(" · "),
      brandWidth,
      { ...brandOpts, color: muted },
    ),
    ...(tipo === "nota"
      ? []
      : [
          texto(
            "Establecimiento " + (venta.emisor.anexo ?? "pendiente"),
            brandWidth,
            { ...brandOpts, color: muted },
          ),
        ]),
  ];
  const logoHeight = printLogo ? printLogo.height + 5 : 0;
  const brandHeight = stacked(brand) + logoHeight;
  const headerHeight =
    (ticket ? brandHeight + boxHeight + 10 : Math.max(brandHeight, boxHeight)) +
    16;

  function drawHeader(page: PDFPage, top: number) {
    let y = top;
    if (logo && printLogo) {
      page.drawImage(logo, {
        x: ticket ? (W - printLogo.width) / 2 : margin,
        y: y - printLogo.height,
        ...printLogo,
      });
      y -= logoHeight;
    }
    for (const t of brand) y = drawTexto(page, t, margin, y, brandWidth);
    const boxX = ticket ? margin : W - margin - boxWidth;
    const boxY = ticket ? y - 10 : top;
    page.drawRectangle({
      x: boxX,
      y: boxY - boxHeight,
      width: boxWidth,
      height: boxHeight,
      borderColor: acento,
      borderWidth: 0.75,
    });
    let yy = boxY - 8;
    for (const [index, t] of textsBox.entries()) {
      yy = drawTexto(page, t, boxX + 10, yy, boxWidth - 20);
      if (index < 3) yy -= 3;
    }
  }

  const bloques: Bloque[] = [];
  const addText = (
    value: string,
    style?: Parameters<typeof texto>[2],
    pad = 5,
  ) => {
    const t = texto(value, ancho, style);
    // Divide textos excepcionalmente largos en unidades paginables.
    for (let i = 0; i < t.lines.length; i += 20) {
      const section = { ...t, lines: t.lines.slice(i, i + 20) };
      bloques.push({
        alto: altoTexto(section) + pad,
        draw: (p, y) => {
          drawTexto(p, section, margin, y, ancho);
        },
      });
    }
  };

  const date =
    venta.fecha && Number.isFinite(venta.fecha.getTime())
      ? fechaLocal(venta.fecha)
      : null;
  const cliente = venta.cliente;
  const fields = [
    ["Cliente", cliente.nombre || "Clientes varios"],
    cliente.documento
      ? ["Doc.", (cliente.tipo === "6" ? "RUC " : "DNI ") + cliente.documento]
      : ["Doc.: sin documento", ""],
    ["Dirección", cliente.direccion ?? "—"],
    ["Placa", cliente.placa ?? "—"],
    [
      tipo === "nota" ? "Fecha" : "Fecha de emisión",
      date ? fechaImpresa(date.dia) + " " + date.hora.slice(0, 5) : "Pendiente",
    ],
    ["Forma de pago", formaPagoImpresion(tipo, venta.pago)],
    [
      "Medio de pago",
      venta.pago.medio ? mediosPago[venta.pago.medio] : "No informado",
    ],
    ["Atendió", venta.atendidoPor ?? "—"],
    ...(cliente.telefono ? [["Teléfono", cliente.telefono]] : []),
    ["Referencia interna", venta.referencia],
  ];
  const fieldGap = ticket ? 9 : 24;
  const fieldWidth = (ancho - fieldGap) / 2;
  for (let i = 0; i < fields.length; i += 2) {
    const pair = fields
      .slice(i, i + 2)
      .map(([k, v]) => [
        texto(k, fieldWidth, { size: small, color: muted }),
        texto(v, fieldWidth, { bold: k === "Cliente" }),
      ]);
    bloques.push({
      alto: Math.max(...pair.map(stacked)) + 6,
      draw: (p, y) =>
        pair.forEach(([k, v], index) => {
          const x = margin + index * (fieldWidth + fieldGap);
          drawTexto(p, v, x, drawTexto(p, k, x, y, fieldWidth), fieldWidth);
        }),
    });
  }
  const faltaDoc =
    tipo === "boleta" &&
    requiereDocumentoBoleta(venta.totales.total, cliente.documento);
  if (faltaDoc)
    addText(
      "Emisión bloqueada: se requiere documento del cliente para una boleta superior a S/ 700.",
      { bold: true, color: acento },
      9,
    );

  function fila(
    values: string[],
    widths: number[],
    opts: {
      x?: number;
      fontSize?: number;
      header?: boolean;
      total?: boolean;
      detalle?: string;
      numericas?: number[];
      partida?: boolean;
      divider?: boolean;
      pad?: number;
    } = {},
  ): Bloque {
    const x = opts.x ?? margin,
      cellPad = opts.pad ?? (ticket ? 3 : 5);
    const w = widths.reduce((a, b) => a + b, 0);
    const cells = values.map((v, i) =>
      texto(v, widths[i] - 2 * cellPad, {
        size: opts.fontSize,
        bold: opts.header || opts.total,
        align: opts.numericas?.includes(i) ? "right" : "left",
      }),
    );
    const metadata = opts.detalle
      ? texto(opts.detalle, widths[0] - 2 * cellPad, {
          size: small,
          color: muted,
        })
      : null;
    const alto =
      Math.max(
        ...cells.map(
          (t, i) =>
            altoTexto(t) + (i === 0 && metadata ? altoTexto(metadata) + 1 : 0),
        ),
      ) +
      2 * cellPad;
    return {
      alto,
      partida: opts.partida,
      draw: (page, top) => {
        if (opts.header || opts.total)
          page.drawRectangle({
            x,
            y: top - alto,
            width: w,
            height: alto,
            color: grey,
          });
        let left = x;
        cells.forEach((t, i) => {
          const y = drawTexto(
            page,
            t,
            left + cellPad,
            top - cellPad,
            widths[i] - 2 * cellPad,
          );
          if (i === 0 && metadata)
            drawTexto(
              page,
              metadata,
              left + cellPad,
              y - 1,
              widths[0] - 2 * cellPad,
            );
          left += widths[i];
        });
        if (opts.divider)
          page.drawLine({
            start: { x, y: top - alto },
            end: { x: x + w, y: top - alto },
            color: rule,
            thickness: 0.45,
          });
      },
    };
  }

  const columns = (
    tipo === "nota"
      ? [0.43, 0.1, 0.16, 0.15, 0.16]
      : [0.29, 0.08, 0.07, 0.14, 0.14, 0.14, 0.14]
  ).map((n) => ancho * n);
  const thead = ticket
    ? null
    : fila(
        tipo === "nota"
          ? [
              "Concepto",
              "Cant.",
              "P. unit. (con IGV)",
              "Dto. (con IGV)",
              "Importe (con IGV)",
            ]
          : [
              "Concepto",
              "Cant.",
              "UM",
              "Valor unit. (sin IGV)",
              "P. unit. (con IGV)",
              "Dto. (con IGV)",
              "Importe (con IGV)",
            ],
        columns,
        {
          header: true,
          numericas: tipo === "nota" ? [1, 2, 3, 4] : [1, 3, 4, 5, 6],
          fontSize: 8.3,
          divider: true,
        },
      );
  if (thead) bloques.push(thead);
  else addText("DETALLE", { bold: true, color: acento }, 4);

  for (const item of venta.lineas) {
    const { base, bruto, descuento, importe } = importesImpresion(item);
    const costo = valorUnitario(bruto, item.cantidad);
    const codigo = codigoProductoImpresion(
      item,
      opts.codigoSunatPredeterminado,
    );
    const info =
      tipo === "nota"
        ? ""
        : "SUNAT " +
          (codigo.codigo ?? "sin código") +
          (codigo.pendiente ? " (pendiente)" : "") +
          " · Afectación " +
          item.afectacion;
    if (ticket) {
      addText(item.descripcion, { bold: true }, 1);
      const dto = descuento ? " - " + valorUnitario(descuento, 1) : "";
      bloques.push(
        fila(
          [item.cantidad + " × " + costo + dto + " =", soles(importe)],
          [ancho * 0.64, ancho * 0.36],
          { numericas: [1], divider: true },
        ),
      );
      if (info)
        addText(
          info + " · UM " + (item.unidad ?? "—"),
          { size: small, color: muted },
          5,
        );
    } else {
      const values =
        tipo === "nota"
          ? [
              item.descripcion,
              String(item.cantidad),
              costo,
              valorUnitario(descuento, 1),
              valorUnitario(importe, 1),
            ]
          : [
              item.descripcion,
              String(item.cantidad),
              item.unidad ?? "—",
              valorUnitario(base, item.cantidad),
              costo,
              valorUnitario(descuento, 1),
              valorUnitario(importe, 1),
            ];
      bloques.push(
        fila(values, columns, {
          detalle: info,
          numericas: tipo === "nota" ? [1, 2, 3, 4] : [1, 3, 4, 5, 6],
          partida: true,
          divider: true,
        }),
      );
    }
  }

  const wTotals = ticket ? ancho : 228;
  const xTotals = W - margin - wTotals;
  const filaTotal = (label: string, amount: number | string, grande = false) =>
    fila(
      [label, typeof amount === "number" ? soles(amount) : amount],
      [wTotals * 0.62, wTotals * 0.38],
      {
        x: xTotals,
        numericas: [1],
        total: grande,
        pad: grande ? 4 : 2.4,
        fontSize: grande ? (ticket ? 10 : 12) : cuerpo,
      },
    );
  const total = (label: string, amount: number | string) =>
    bloques.push(filaTotal(label, amount));
  const r = resumen(venta);
  const filasTotales = [
    filaTotal(
      tipo === "nota" ? "Subtotal" : "Operaciones gravadas",
      tipo === "nota" ? r.subtotal : r["10"],
    ),
    ...(tipo === "factura"
      ? [
          filaTotal("Operaciones exoneradas", r["20"]),
          filaTotal("Operaciones inafectas", r["30"]),
        ]
      : []),
    filaTotal("IGV", venta.totales.igv),
    filaTotal("TOTAL · PEN", venta.totales.total, true),
  ];
  bloques.push({ alto: 7, draw: () => {} });
  const son = texto("SON:", wTotals - 14, { bold: true, size: small });
  const letras = texto(importeEnLetras(venta.totales.total), wTotals - 14, {
    bold: true,
    size: small,
  });
  const altoTotales =
    filasTotales.reduce((sum, row) => sum + row.alto, 0) +
    altoTexto(son) +
    altoTexto(letras) +
    9;
  bloques.push({
    alto: altoTotales,
    draw(page, top) {
      let cursor = top;
      for (const row of filasTotales) {
        row.draw(page, cursor);
        cursor -= row.alto;
      }
      cursor = drawTexto(page, son, xTotals + 7, cursor - 4, wTotals - 14);
      drawTexto(page, letras, xTotals + 7, cursor, wTotals - 14);
      page.drawRectangle({
        x: xTotals,
        y: top - altoTotales,
        width: wTotals,
        height: altoTotales,
        borderColor: rule,
        borderWidth: 0.45,
      });
    },
  });
  bloques.push({ alto: 5, draw: () => {} });
  // TODO SUNAT: si se recibió un pago anticipado real, corresponde documentar el anticipo
  // por separado y luego regularizarlo. Esta impresión solo muestra un adelanto informado.
  if (
    tipo === "nota" ||
    (tipo === "factura" &&
      (venta.pago.forma === "credito" || venta.pago.adelanto !== null))
  ) {
    total("Adelanto informado", venta.pago.adelanto ?? "Sin dato");
    total("Saldo pendiente", venta.pago.saldo);
  }
  if (tipo === "factura" && venta.pago.cuotas.length) {
    const widths = [wTotals * 0.18, wTotals * 0.42, wTotals * 0.4];
    const x = W - margin - wTotals;
    addText("Cuotas de crédito", { bold: true, align: "right" }, 3);
    bloques.push(
      fila(["N.º", "Vencimiento", "Importe"], widths, {
        x,
        numericas: [2],
        fontSize: small,
        divider: true,
      }),
    );
    for (const [i, q] of venta.pago.cuotas.entries())
      bloques.push(
        fila([String(i + 1), fechaImpresa(q.fecha), soles(q.importe)], widths, {
          x,
          numericas: [2],
          fontSize: small,
          divider: true,
        }),
      );
  }
  if (tipo === "factura" && venta.detraccion)
    total(
      "Detracción · " +
        venta.detraccion.codigo +
        " · " +
        venta.detraccion.porcentaje +
        "%",
      venta.detraccion.importe,
    );
  if (tipo === "factura" && venta.retencion)
    total(
      "Retención · " + venta.retencion.porcentaje + "%",
      venta.retencion.importe,
    );
  if (venta.observaciones)
    addText(
      "Observaciones: " + venta.observaciones,
      { size: small, color: muted },
      7,
    );
  if (tipo !== "nota") {
    const pendientes = revisarVenta(tipo, venta);
    if (pendientes.length)
      addText(
        "Por confirmar: " + pendientes.join("; ") + ".",
        { size: small, color: muted },
        7,
      );
    const qr = 30 * mm;
    const footWidth = ticket ? ancho : ancho - qr - 13;
    const foot = [
      texto("Hash · pendiente del proveedor", footWidth, {
        size: small,
        bold: true,
      }),
      texto(
        "Representación impresa de la " +
          (tipo === "factura"
            ? "factura electrónica"
            : "boleta de venta electrónica"),
        footWidth,
        { size: small },
      ),
      texto("Consulta del comprobante · pendiente del proveedor", footWidth, {
        size: small,
        color: muted,
      }),
      texto(consulta, footWidth, { size: small - 0.5, color: muted }),
    ];
    const qrText = texto("QR pendiente del proveedor", qr - 12, {
      size: small,
      align: "center",
      color: muted,
    });
    bloques.push({
      alto:
        (ticket ? qr + 9 + stacked(foot) : Math.max(qr, stacked(foot))) + 10,
      draw: (p, top) => {
        const y = top - 5,
          qx = ticket ? (W - qr) / 2 : margin;
        p.drawRectangle({
          x: qx,
          y: y - qr,
          width: qr,
          height: qr,
          borderColor: rule,
          borderWidth: 0.65,
        });
        drawTexto(p, qrText, qx + 6, y - (qr - altoTexto(qrText)) / 2, qr - 12);
        let fy = ticket ? y - qr - 8 : y;
        const fx = ticket ? margin : margin + qr + 13;
        for (const t of foot) fy = drawTexto(p, t, fx, fy, footWidth);
      },
    });
  }

  const bottom = margin + 10;
  const height = ticket
    ? Math.max(
        225,
        headerHeight +
          bloques.reduce((sum, b) => sum + b.alto, 0) +
          margin +
          bottom +
          3,
      )
    : 841.89;
  let page = doc.addPage([W, height]),
    y = height - margin - headerHeight;
  drawHeader(page, height - margin);
  bloques.forEach((b, i) => {
    const next = b === thead ? (bloques[i + 1]?.alto ?? 0) : 0;
    if (!ticket && y - b.alto - next < bottom) {
      page = doc.addPage([W, height]);
      let top = height - margin;
      top = drawTexto(
        page,
        texto(titulos[tipo] + " · " + ident, ancho, {
          bold: true,
          size: ticket ? 8.5 : 11,
          color: acento,
        }),
        margin,
        top,
        ancho,
      );
      y =
        drawTexto(
          page,
          texto(label, ancho, { size: small, color: muted }),
          margin,
          top - 2,
          ancho,
        ) - 8;
      if (b.partida && thead) {
        thead.draw(page, y);
        y -= thead.alto;
      }
    }
    b.draw(page, y);
    y -= b.alto;
  });
  doc.getPages().forEach((p, i, a) =>
    drawTexto(
      p,
      texto(i + 1 + " / " + a.length, ancho, {
        size: 7,
        color: muted,
        align: "right",
      }),
      margin,
      margin,
      ancho,
    ),
  );
  return doc.save();
}

export const renderNota = (
  v: Venta,
  f: FormatoImpresion,
  opts?: Uint8Array | OpcionesImpresion,
) => imprimir("nota", v, f, opts);
export const renderBoleta = (
  v: Venta,
  f: FormatoImpresion,
  opts?: Uint8Array | OpcionesImpresion,
) => imprimir("boleta", v, f, opts);
export const renderFactura = (
  v: Venta,
  f: FormatoImpresion,
  opts?: Uint8Array | OpcionesImpresion,
) => imprimir("factura", v, f, opts);
