import { esRecepcionPreliminar } from "./acta-comercial.ts";
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import {
  calidadesFirmante,
  estadosRevision,
  etiquetaEstado,
  nivelesCombustible,
  puntosDe,
  revisionDe,
  textoPiezaRetirada,
  type ActaGuardada,
  type DatosActaVisita,
} from "./actas.ts";

import {
  anexoFotografico,
  dibujarFirma,
  evidenciaVacia,
  incrustarFirmas,
  type EvidenciaPdf,
} from "./evidencias-pdf.ts";
import {
  zonasDano,
  describirDano,
  vistasLaterales,
  perfilVehiculo,
  marcasLaterales,
  type DanoVehiculo,
} from "./danos-vehiculo.ts";

const A4 = { ancho: 595.28, alto: 841.89 };
const margen = 40;
const util = A4.ancho - margen * 2;
const tinta = rgb(0.12, 0.13, 0.15);
const gris = rgb(0.36, 0.38, 0.41);
const linea = rgb(0.78, 0.8, 0.82);
const fondo = rgb(0.95, 0.95, 0.96);
const vino = rgb(0.49, 0.07, 0.16);
const blanco = rgb(1, 1, 1);

const fecha = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima",
  dateStyle: "short",
  timeStyle: "short",
});
const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 3 });
const combustibleImpreso: Record<string, string> = {
  vacío: "Vacío",
  "1/4": "1/4",
  "1/2": "1/2",
  "3/4": "3/4",
  lleno: "Lleno",
};

/** Texto que la fuente estándar puede dibujar (WinAnsi); lo demás se reemplaza por «?». */
function imprimible(valor: string, fuente: PDFFont) {
  return [...valor.replace(/[−–—]/g, "-").replace(/\s+/g, " ")]
    .map((c) => {
      try {
        fuente.encodeText(c);
        return c;
      } catch {
        return "?";
      }
    })
    .join("");
}

function partir(valor: string, fuente: PDFFont, tamano: number, ancho: number) {
  const lineas: string[] = [];
  for (const parrafo of valor.split(/\n+/)) {
    let actual = "";
    for (const palabra of imprimible(parrafo, fuente).split(" ")) {
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (actual && fuente.widthOfTextAtSize(prueba, tamano) > ancho) {
        lineas.push(actual);
        actual = "";
      }
      if (fuente.widthOfTextAtSize(palabra, tamano) > ancho) {
        for (const letra of palabra) {
          if (
            actual &&
            fuente.widthOfTextAtSize(actual + letra, tamano) > ancho
          ) {
            lineas.push(actual);
            actual = "";
          }
          actual += letra;
        }
      } else actual = actual ? actual + " " + palabra : palabra;
    }
    if (actual) lineas.push(actual);
  }
  return lineas;
}

export async function renderActa(
  datos: DatosActaVisita,
  tipo: "ingreso" | "salida",
  logo?: Uint8Array | null,
  plantilla = false,
  evidencia: EvidenciaPdf = evidenciaVacia,
): Promise<Uint8Array> {
  const acta = datos.actas.find((a) => a.tipo === tipo);
  const ingreso = datos.actas.find((a) => a.tipo === "ingreso");
  const salida = tipo === "salida";
  // PT-20/21: sin revisión registrada, el ingreso es la recepción preliminar, no el acta.
  const preliminar = !salida && esRecepcionPreliminar(datos, plantilla);
  const titulo = salida
    ? "ACTA DE SALIDA Y CONFORMIDAD"
    : preliminar
      ? "RECEPCIÓN PRELIMINAR"
      : "ACTA DE INGRESO";

  const doc = await PDFDocument.create();
  doc.setTitle(`${titulo} · ${datos.vehiculo.placa}`);
  doc.setAuthor(datos.empresa?.nombre_comercial || "Sefting");
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const imagen = logo ? await doc.embedPng(logo).catch(() => null) : null;
  const firmas = plantilla ? {} : await incrustarFirmas(doc, evidencia);

  let pagina: PDFPage = doc.addPage([A4.ancho, A4.alto]);
  let y = A4.alto - margen;

  const escribir = (
    valor: string,
    x: number,
    alto: number,
    opciones: {
      tamano?: number;
      fuente?: PDFFont;
      color?: RGB;
      pagina?: PDFPage;
    } = {},
  ) =>
    (opciones.pagina ?? pagina).drawText(
      imprimible(valor, opciones.fuente ?? normal),
      {
        x,
        y: alto,
        size: opciones.tamano ?? 9,
        font: opciones.fuente ?? normal,
        color: opciones.color ?? tinta,
      },
    );
  const derecha = (
    valor: string,
    xDerecha: number,
    alto: number,
    tamano = 9,
    fuente = normal,
    color = tinta,
  ) =>
    escribir(
      valor,
      xDerecha - fuente.widthOfTextAtSize(imprimible(valor, fuente), tamano),
      alto,
      {
        tamano,
        fuente,
        color,
      },
    );
  const caja = (
    x: number,
    arriba: number,
    ancho: number,
    alto: number,
    relleno?: RGB,
  ) =>
    pagina.drawRectangle({
      x,
      y: arriba - alto,
      width: ancho,
      height: alto,
      borderColor: linea,
      borderWidth: 0.7,
      color: relleno,
    });
  const casilla = (x: number, centro: number, marcada: boolean, lado = 9) => {
    pagina.drawRectangle({
      x,
      y: centro - lado / 2,
      width: lado,
      height: lado,
      borderColor: gris,
      borderWidth: 0.8,
    });
    if (marcada) {
      pagina.drawLine({
        start: { x: x + 1.8, y: centro - lado / 2 + 1.8 },
        end: { x: x + lado - 1.8, y: centro + lado / 2 - 1.8 },
        thickness: 1.3,
        color: vino,
      });
      pagina.drawLine({
        start: { x: x + 1.8, y: centro + lado / 2 - 1.8 },
        end: { x: x + lado - 1.8, y: centro - lado / 2 + 1.8 },
        thickness: 1.3,
        color: vino,
      });
    }
  };
  const pie = (p: PDFPage, numero: number) => {
    escribir(
      (plantilla
        ? "Plantilla manual"
        : (datos.orden?.codigo ? datos.orden.codigo + " · " : "") +
          "Visita " +
          datos.visita.id) +
        " · Página " +
        numero,
      margen,
      24,
      {
        tamano: 7,
        color: gris,
        pagina: p,
      },
    );
  };
  /** Pasa a otra página si no cabe un bloque de «alto» puntos. */
  const reservar = (alto: number) => {
    if (y - alto >= margen + 14) return;
    pagina = doc.addPage([A4.ancho, A4.alto]);
    y = A4.alto - margen;
  };
  const tituloSeccion = (valor: string) => {
    reservar(24);
    escribir(valor.toUpperCase(), margen, y - 10, {
      tamano: 8.5,
      fuente: negrita,
      color: vino,
    });
    y -= 16;
  };
  const parrafo = (valor: string, tamano = 9, fuente = normal, sangria = 0) => {
    for (const fila of partir(valor, fuente, tamano, util - sangria)) {
      reservar(tamano + 4);
      escribir(fila, margen + sangria, y - tamano, { tamano, fuente });
      y -= tamano + 3.5;
    }
  };
  const renglones = (cantidadRenglones: number) => {
    for (let i = 0; i < cantidadRenglones; i++) {
      reservar(18);
      y -= 16;
      pagina.drawLine({
        start: { x: margen, y },
        end: { x: margen + util, y },
        thickness: 0.5,
        color: linea,
      });
    }
    y -= 4;
  };

  // ------------------------------------------------------------ Encabezado
  const empresa = datos.empresa;
  let xTexto = margen;
  if (imagen) {
    const escala = Math.min(46 / imagen.width, 46 / imagen.height);
    pagina.drawImage(imagen, {
      x: margen,
      y: y - imagen.height * escala,
      width: imagen.width * escala,
      height: imagen.height * escala,
    });
    xTexto = margen + imagen.width * escala + 10;
  }
  escribir(empresa?.nombre_comercial || "SEFTING", xTexto, y - 13, {
    tamano: 14,
    fuente: negrita,
    color: vino,
  });
  const datosEmpresa = [
    empresa?.nombre,
    empresa?.ruc && `RUC ${empresa.ruc}`,
    empresa?.direccion,
    empresa?.telefono && `Tel. ${empresa.telefono}`,
  ].filter(Boolean) as string[];
  datosEmpresa.forEach((valor, i) =>
    escribir(valor, xTexto, y - 26 - i * 10, { tamano: 7.8, color: gris }),
  );
  const anchoTitulo = 196;
  caja(margen + util - anchoTitulo, y, anchoTitulo, 58, fondo);
  derecha(
    titulo,
    margen + util - 8,
    y - 16,
    salida || preliminar ? 9.5 : 11,
    negrita,
    vino,
  );
  derecha(
    `Placa ${datos.vehiculo.placa}`,
    margen + util - 8,
    y - 32,
    10,
    negrita,
  );
  derecha(
    acta
      ? fecha.format(new Date(acta.registrada))
      : "Fecha: ____ /____ /______",
    margen + util - 8,
    y - 47,
    8.5,
    normal,
    gris,
  );
  y -= 70;

  // ------------------------------------------------------------ Cliente y vehículo
  tituloSeccion("Cliente y vehículo");
  const v = datos.vehiculo;
  const izquierda: [string, string][] = [
    ["Cliente", datos.cliente.nombre],
    ["DNI / RUC", datos.cliente.documento || "—"],
    ["Teléfono", datos.cliente.telefono || "—"],
  ];
  const derechaDatos: [string, string][] = [
    ["Vehículo", [v.marca, v.modelo, v.anio].filter(Boolean).join(" ")],
    ["Color", v.color || "—"],
    ["VIN / serie", v.vin || "—"],
  ];
  const altoDatos = 3 * 13 + 10;
  caja(margen, y, util, altoDatos);
  const mitad = util / 2;
  [izquierda, derechaDatos].forEach((filas, columna) =>
    filas.forEach(([etiqueta, valor], i) => {
      const x = margen + 8 + columna * mitad;
      escribir(etiqueta, x, y - 14 - i * 13, { tamano: 7.8, color: gris });
      if (plantilla)
        pagina.drawLine({
          start: { x: x + 62, y: y - 16 - i * 13 },
          end: { x: x + mitad - 16, y: y - 16 - i * 13 },
          thickness: 0.5,
          color: gris,
        });
      else
        escribir(valor, x + 62, y - 14 - i * 13, {
          tamano: 9,
          fuente: negrita,
        });
    }),
  );
  y -= altoDatos + 8;

  // Kilometraje y combustible
  reservar(34);
  caja(margen, y, util, 30);
  escribir(
    salida ? "Kilometraje de salida" : "Kilometraje de ingreso",
    margen + 8,
    y - 12,
    { tamano: 7.8, color: gris },
  );
  escribir(
    acta ? `${cantidad.format(acta.kilometraje)} km` : "__________ km",
    margen + 8,
    y - 24,
    { tamano: 10, fuente: negrita },
  );
  if (salida && ingreso)
    escribir(
      `Al ingreso: ${cantidad.format(ingreso.kilometraje)} km`,
      margen + 100,
      y - 24,
      { tamano: 7.8, color: gris },
    );
  const xGas = margen + util - 5 * 42 - 8;
  escribir("Combustible", xGas - 58, y - 18, { tamano: 7.8, color: gris });
  nivelesCombustible.forEach((nivel, i) => {
    const marcado = acta?.combustible === nivel;
    const x = xGas + i * 42;
    pagina.drawRectangle({
      x,
      y: y - 24,
      width: 40,
      height: 16,
      color: marcado ? vino : undefined,
      borderColor: marcado ? vino : gris,
      borderWidth: 0.7,
    });
    const etiqueta = combustibleImpreso[nivel];
    escribir(
      etiqueta,
      x + 20 - normal.widthOfTextAtSize(etiqueta, 7.8) / 2,
      y - 18.5,
      {
        tamano: 7.8,
        fuente: marcado ? negrita : normal,
        color: marcado ? blanco : tinta,
      },
    );
  });
  y -= 40;

  // ------------------------------------------------------------ Revisión
  tituloSeccion(
    salida
      ? "Revisión del vehículo al entregarlo"
      : "Revisión del vehículo al recibirlo",
  );
  const revision = acta ? revisionDe(acta.revision) : null;
  const revisionIngreso = ingreso ? revisionDe(ingreso.revision) : null;
  const columnasEstado = estadosRevision.length;
  const anchoEstado = salida ? 36 : 46;
  const anchoIngreso = salida ? 54 : 0;
  // Dos columnas de puntos para que el acta quepa en una hoja.
  const puntos = puntosDe(revision ?? revisionIngreso);
  const filasPorColumna = Math.ceil(puntos.length / 2);
  const anchoColumna = (util - 10) / 2;
  const altoFila = 15;
  reservar(altoFila * (filasPorColumna + 1) + 6);
  for (let columna = 0; columna < 2; columna++) {
    const x0 = margen + columna * (anchoColumna + 10);
    const xEstados = x0 + anchoColumna - columnasEstado * anchoEstado;
    caja(x0, y, anchoColumna, altoFila, fondo);
    escribir("Punto", x0 + 6, y - 10.5, { tamano: 7.5, fuente: negrita });
    if (salida)
      escribir("Al ingreso", xEstados - anchoIngreso + 4, y - 10.5, {
        tamano: 7.5,
        fuente: negrita,
      });
    estadosRevision.forEach(([, etiqueta], i) =>
      escribir(
        etiqueta,
        xEstados +
          i * anchoEstado +
          anchoEstado / 2 -
          negrita.widthOfTextAtSize(etiqueta, 7.5) / 2,
        y - 10.5,
        {
          tamano: 7.5,
          fuente: negrita,
        },
      ),
    );
    puntos
      .slice(columna * filasPorColumna, (columna + 1) * filasPorColumna)
      .forEach(([clave, etiqueta], fila) => {
        const arriba = y - altoFila * (fila + 1);
        caja(x0, arriba, anchoColumna, altoFila);
        escribir(etiqueta, x0 + 6, arriba - 10.5, { tamano: 8 });
        if (salida) {
          const previo = revisionIngreso?.items[clave];
          escribir(
            previo ? etiquetaEstado[previo] : "—",
            xEstados - anchoIngreso + 4,
            arriba - 10.5,
            {
              tamano: 7.8,
              color: previo && previo !== "bien" ? vino : gris,
            },
          );
        }
        estadosRevision.forEach(([estado], i) =>
          casilla(
            xEstados + i * anchoEstado + anchoEstado / 2 - 4.5,
            arriba - altoFila / 2,
            revision?.items[clave] === estado,
          ),
        );
      });
  }
  y -= altoFila * (filasPorColumna + 1) + 10;

  const detalle = revision?.detalle;
  escribir("Daños y faltantes:", margen, y - 9, {
    tamano: 8.3,
    fuente: negrita,
  });
  y -= 2;
  if (detalle) {
    y -= 10;
    parrafo(detalle, 9);
  } else if (revision) {
    y -= 10;
    parrafo(
      revision.danos?.length
        ? "Consulta el mapa de daños."
        : "Sin daños ni faltantes declarados.",
      9,
    );
  } else renglones(2);
  const objetos = revision?.objetos;
  const llaves = revision?.llaves;
  reservar(16);
  escribir("Objetos y documentos que quedan en el vehículo:", margen, y - 10, {
    tamano: 8.3,
    fuente: negrita,
  });
  y -= 12;
  if (revision)
    parrafo(
      `${objetos || "Ninguno declarado."}${llaves != null ? ` · Llaves entregadas: ${llaves}` : ""}`,
      9,
    );
  else renglones(1);
  if (
    acta?.observaciones &&
    !acta.observaciones.startsWith("Retiro sin trabajo")
  ) {
    reservar(16);
    escribir("Observaciones:", margen, y - 10, {
      tamano: 8.3,
      fuente: negrita,
    });
    y -= 12;
    parrafo(acta.observaciones, 9);
  }
  y -= 6;

  const dibujarDanos = (titulo: string, danos: DanoVehiculo[] | undefined) => {
    if (!plantilla && danos === undefined) return;
    reservar(160);
    tituloSeccion(titulo);
    const x = margen + 10,
      arriba = y - 3,
      ancho = 104,
      alto = 124;
    const px = (n: number) => x + (ancho * n) / 100,
      py = (n: number) => arriba - (alto * n) / 100;
    pagina.drawRectangle({
      x: px(22),
      y: py(98),
      width: ancho * 0.56,
      height: alto * 0.96,
      borderColor: gris,
      borderWidth: 1,
      color: fondo,
    });
    for (const [xx, yy] of [
      [17, 15],
      [77, 15],
      [17, 71],
      [77, 71],
    ])
      pagina.drawRectangle({
        x: px(xx),
        y: py(yy + 15),
        width: ancho * 0.06,
        height: alto * 0.15,
        color: gris,
      });
    for (const yy of [27, 37, 67, 77])
      pagina.drawLine({
        start: { x: px(30), y: py(yy) },
        end: { x: px(70), y: py(yy) },
        thickness: 0.7,
        color: gris,
      });
    zonasDano.forEach(([k, etiqueta, zx, zy], i) => {
      const n = danos?.filter((d) => d.zona === k).length ?? 0;
      if (n || plantilla) {
        pagina.drawCircle({
          x: px(zx),
          y: py(zy),
          size: 4.5,
          borderColor: vino,
          borderWidth: 0.7,
          color: n ? vino : blanco,
        });
        escribir(String(i + 1), px(zx) - 2.6, py(zy) - 2, {
          tamano: 5.5,
          color: n ? blanco : vino,
        });
        escribir(
          i + 1 + ". " + etiqueta + (n ? " (" + n + ")" : ""),
          margen + 135,
          arriba - 8 - i * 10,
          { tamano: 8 },
        );
      }
    });
    y -= 134;
    reservar(84);
    vistasLaterales.forEach((vista, i) => {
      const lx = margen + i * (util / 2),
        ly = y - 13,
        w = util / 2 - 14,
        h = 54;
      const sx = (n: number) => lx + (w * n) / 100,
        sy = (n: number) => ly - (h * n) / 100;
      escribir(vista.nombre + " (frente a la izquierda)", lx, y - 8, {
        tamano: 7.5,
        fuente: negrita,
      });
      perfilVehiculo.slice(1).forEach(([xx, yy], j) => {
        const [ax, ay] = perfilVehiculo[j];
        pagina.drawLine({
          start: { x: sx(ax), y: sy(ay) },
          end: { x: sx(xx), y: sy(yy) },
          thickness: 0.8,
          color: gris,
        });
      });
      for (const xx of [22, 80])
        pagina.drawCircle({
          x: sx(xx),
          y: sy(76),
          size: 7,
          borderColor: gris,
          borderWidth: 0.8,
          color: fondo,
        });
      vista.zonas.forEach((k, j) => {
        const n = danos?.filter((d) => d.zona === k).length ?? 0;
        if (n || plantilla) {
          const [xx, yy] = marcasLaterales[j],
            id = zonasDano.findIndex((z) => z[0] === k) + 1;
          pagina.drawCircle({
            x: sx(xx),
            y: sy(yy),
            size: 5,
            color: n ? vino : blanco,
            borderColor: vino,
            borderWidth: 0.7,
          });
          escribir(String(id), sx(xx) - 2.7, sy(yy) - 2, {
            tamano: 6,
            color: n ? blanco : vino,
          });
        }
      });
    });
    y -= 79;
    if (danos?.length)
      for (const d of danos)
        parrafo(
          zonasDano.findIndex(([k]) => k === d.zona) +
            1 +
            ". " +
            describirDano(d),
          8.5,
        );
    else if (plantilla) renglones(3);
    else parrafo("Sin daños registrados en el mapa.", 8.5);
  };
  if (salida && !plantilla)
    dibujarDanos("Mapa de daños al ingreso", revisionIngreso?.danos);
  dibujarDanos(
    salida ? "Mapa de daños al entregar" : "Mapa de daños al recibir",
    revision?.danos,
  );
  if (plantilla && !salida) {
    tituloSeccion("Motivo de ingreso y fallas reportadas");
    renglones(3);
  } else if (!salida && datos.orden?.motivo_ingreso) {
    tituloSeccion("Motivo de ingreso y fallas reportadas");
    parrafo(datos.orden.motivo_ingreso, 9);
    if (datos.orden.problemas_reportados)
      parrafo("Reporta el cliente: " + datos.orden.problemas_reportados, 8.8);
  }
  // ------------------------------------------------------------ Trabajos (salida)
  if (salida) {
    tituloSeccion("Trabajos realizados y productos entregados");
    const retiro = acta?.observaciones.startsWith("Retiro sin trabajo");
    if (retiro && acta)
      parrafo(
        acta.observaciones.replace(
          "Retiro sin trabajo: ",
          "Retiro sin trabajo. Motivo: ",
        ),
        9,
      );
    else if (datos.trabajos.length) {
      const altoFilaTrabajo = 15;
      reservar(altoFilaTrabajo * 2);
      caja(margen, y, util, altoFilaTrabajo, fondo);
      escribir("Tipo", margen + 6, y - 10.5, { tamano: 7.5, fuente: negrita });
      escribir("Descripción", margen + 76, y - 10.5, {
        tamano: 7.5,
        fuente: negrita,
      });
      derecha("Cantidad", margen + util - 6, y - 10.5, 7.5, negrita);
      y -= altoFilaTrabajo;
      for (const trabajo of datos.trabajos) {
        const filas = partir(trabajo.descripcion, normal, 8.5, util - 150);
        const alto = Math.max(altoFilaTrabajo, filas.length * 11 + 5);
        reservar(alto);
        caja(margen, y, util, alto);
        escribir(
          trabajo.tipo === "servicio" ? "Servicio" : "Repuesto",
          margen + 6,
          y - 10.5,
          { tamano: 8.3, color: gris },
        );
        filas.forEach((fila, i) =>
          escribir(fila, margen + 76, y - 10.5 - i * 11, { tamano: 8.5 }),
        );
        derecha(
          cantidad.format(trabajo.cantidad),
          margen + util - 6,
          y - 10.5,
          8.5,
        );
        y -= alto;
      }
      y -= 6;
    } else if (plantilla) renglones(3);
    else
      parrafo(
        "Sin líneas de venta verificadas; no se certifican trabajos a partir de la cotización.",
        9,
      );
    if (!plantilla && datos.aviso_trabajos) parrafo(datos.aviso_trabajos, 9);
    if (datos.orden?.mecanico)
      parrafo(`Responsable del trabajo: ${datos.orden.mecanico}`, 8.3);
    if (datos.orden && datos.orden.garantia_dias > 0)
      parrafo(
        `Garantía: ${datos.orden.garantia_dias} días${datos.orden.garantia_hasta ? `, hasta el ${datos.orden.garantia_hasta.split("-").reverse().join("/")}` : ""}.`,
        8.3,
      );
    y -= 4;
  }

  if (salida && !plantilla && datos.piezas_retiradas?.length) {
    tituloSeccion("Piezas retiradas");
    for (const p of datos.piezas_retiradas)
      parrafo("• " + textoPiezaRetirada(p), 8.8);
    y -= 4;
  }
  // ------------------------------------------------------------ Declaración
  tituloSeccion(salida ? "Conformidad del cliente" : "Declaración");
  if (salida) {
    parrafo(
      "Quien firma por el cliente declara recibir el vehículo en el estado descrito en esta acta, con los trabajos y productos detallados.",
      8.8,
    );
    reservar(18);
    y -= 4;
    casilla(margen, y - 6, acta?.conforme === true);
    escribir("Recibe conforme", margen + 14, y - 9, {
      tamano: 9,
      fuente: negrita,
    });
    casilla(margen + 120, y - 6, acta?.conforme === false);
    escribir("Recibe con observaciones", margen + 134, y - 9, {
      tamano: 9,
      fuente: negrita,
    });
    y -= 18;
    escribir("Observaciones del cliente:", margen, y - 9, {
      tamano: 8.3,
      fuente: negrita,
    });
    y -= 12;
    if (acta?.observacion_cliente) parrafo(acta.observacion_cliente, 9);
    else if (acta?.conforme === true) parrafo("Ninguna.", 9);
    else renglones(2);
  } else
    parrafo(
      "Quien firma por el cliente declara que el vehículo ingresa en el estado descrito en esta acta y autoriza su revisión. Se recomienda no dejar objetos de valor en el vehículo; los objetos no declarados en esta acta no quedan bajo custodia del taller.",
      8.8,
    );

  // ------------------------------------------------------------ Firmas
  const altoFirmas = 116;
  reservar(altoFirmas + 10);
  y = Math.min(y - 10, margen + 14 + altoFirmas);
  const anchoFirma = (util - 16) / 2;
  const firmante = acta?.firmante_nombre;
  const bloques: {
    titulo: string;
    filas: [string, string][];
    calidad?: boolean;
    firma?: (typeof firmas)["cliente"];
  }[] = [
    {
      titulo: "POR EL TALLER",
      filas: [
        ["Nombre", acta?.registrada_por ?? ""],
        ["Cargo", ""],
      ],
      firma: firmas.taller,
    },
    {
      titulo: salida ? "RECIBE POR EL CLIENTE" : "ENTREGA POR EL CLIENTE",
      filas: [
        ["Nombre", firmante ?? ""],
        ["DNI / RUC", acta?.firmante_documento ?? ""],
      ],
      calidad: true,
      firma: firmas.cliente,
    },
  ];
  bloques.forEach((bloque, i) => {
    const x = margen + i * (anchoFirma + 16);
    caja(x, y, anchoFirma, altoFirmas);
    escribir(bloque.titulo, x + 8, y - 13, {
      tamano: 7.8,
      fuente: negrita,
      color: vino,
    });
    pagina.drawLine({
      start: { x: x + 20, y: y - 52 },
      end: { x: x + anchoFirma - 20, y: y - 52 },
      thickness: 0.7,
      color: tinta,
    });
    if (bloque.firma)
      dibujarFirma(
        pagina,
        normal,
        bloque.firma,
        x + 20,
        y - 52,
        anchoFirma - 40,
        34,
        { y: y - 62, tamano: 6.5 },
      );
    else
      escribir(
        "Firma",
        x + anchoFirma / 2 - normal.widthOfTextAtSize("Firma", 7.5) / 2,
        y - 62,
        { tamano: 7.5, color: gris },
      );
    bloque.filas.forEach(([etiqueta, valor], fila) => {
      const alto = y - 78 - fila * 13;
      escribir(`${etiqueta}:`, x + 8, alto, { tamano: 7.8, color: gris });
      if (valor)
        escribir(valor, x + 56, alto, { tamano: 8.5, fuente: negrita });
      else
        pagina.drawLine({
          start: { x: x + 56, y: alto - 2 },
          end: { x: x + anchoFirma - 10, y: alto - 2 },
          thickness: 0.5,
          color: linea,
        });
    });
    if (bloque.calidad) {
      const alto = y - 106;
      let xCalidad = x + 8;
      for (const [valor, etiqueta] of calidadesFirmante) {
        const corto = valor === "representante" ? "Repr. empresa" : etiqueta;
        casilla(xCalidad, alto + 3, acta?.firmante_calidad === valor, 7.5);
        escribir(corto, xCalidad + 10, alto, { tamano: 7.2 });
        xCalidad += 10 + normal.widthOfTextAtSize(corto, 7.2) + 8;
      }
    }
  });

  if (!plantilla && evidencia.fotos?.length)
    await anexoFotografico(
      doc,
      normal,
      negrita,
      evidencia.fotos,
      tipo,
      datos.vehiculo.placa,
    );
  doc.getPages().forEach((p, i) => pie(p, i + 1));
  return doc.save();
}

/** Resumen de una revisión para mostrarla en pantalla: solo lo que no está bien. */
export function observacionesRevision(acta: ActaGuardada) {
  const revision = revisionDe(acta.revision);
  if (!revision) return null;
  return puntosDe(revision)
    .filter(
      ([clave]) => revision.items[clave] && revision.items[clave] !== "bien",
    )
    .map(
      ([clave, etiqueta]) =>
        `${etiqueta}: ${etiquetaEstado[revision.items[clave]]}`,
    );
}
