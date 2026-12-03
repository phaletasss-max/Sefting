type Monto = number | string;

export type LineaPreparacion = {
  nombre: string;
  unidad: string;
  cantidad: Monto;
  precio_unitario: Monto;
  descuento: Monto;
  subtotal: Monto;
  igv: Monto;
  total: Monto;
};

export type DocumentoPreparacion = {
  id: string;
  tipo: "01" | "03";
  estado: "preparado" | "descartado" | "muestra";
  fecha: string | null;
  emisor_ruc: string;
  emisor_nombre: string;
  emisor_direccion: string;
  emisor_telefono?: string;
  emisor_email?: string;
  receptor_tipo: "1" | "6";
  receptor_documento: string;
  receptor_nombre: string;
  forma_pago: "contado" | "credito";
  saldo_pendiente: Monto;
  vencimiento: string | null;
  moneda: "PEN";
  subtotal: Monto;
  igv: Monto;
  total: Monto;
  lineas: LineaPreparacion[];
};

const currency = new Intl.NumberFormat("es-PE", {
  currency: "PEN",
  style: "currency",
});
const date = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Lima",
});
const money = (value: Monto) => currency.format(Number(value));
const decimal = (value: Monto, precision = 2) =>
  Number(value).toFixed(precision);
const tipoNombre = (tipo: DocumentoPreparacion["tipo"]) =>
  tipo === "01" ? "factura" : "boleta";

export function tituloPreparacion(doc: DocumentoPreparacion) {
  return (
    (doc.estado === "muestra" ? "Muestra de " : "Borrador de ") +
    tipoNombre(doc.tipo)
  );
}

export const avisoPreparacion = "Documento no emitido · Sin validez tributaria";

export function lineasPdfPreparacion(doc: DocumentoPreparacion) {
  return [
    avisoPreparacion,
    "Referencia interna: " + doc.id,
    ...(doc.fecha ? ["Preparado: " + date.format(new Date(doc.fecha))] : []),
    ...(doc.estado === "descartado" ? ["Estado: preparación descartada"] : []),
    "Emisor: " + doc.emisor_nombre + " · RUC " + doc.emisor_ruc,
    doc.emisor_direccion,
    ...[doc.emisor_telefono, doc.emisor_email].filter(
      (value): value is string => Boolean(value),
    ),
    "Receptor: " +
      doc.receptor_nombre +
      (doc.receptor_documento
        ? " · " +
          (doc.receptor_tipo === "6" ? "RUC " : "DNI ") +
          doc.receptor_documento
        : ""),
    "Forma de pago prevista: " +
      (doc.forma_pago === "credito" ? "Crédito" : "Contado"),
    ...(doc.vencimiento
      ? [
          "Saldo previsto: " +
            money(doc.saldo_pendiente) +
            " · Vencimiento: " +
            doc.vencimiento,
        ]
      : []),
    ...doc.lineas.flatMap((linea, i) => [
      i +
        1 +
        ". " +
        linea.nombre +
        " · " +
        Number(linea.cantidad) +
        " " +
        linea.unidad,
      "Precio de referencia " +
        money(linea.precio_unitario) +
        " · Descuento " +
        money(linea.descuento) +
        " · Base " +
        money(linea.subtotal) +
        " · IGV " +
        money(linea.igv) +
        " · Total " +
        money(linea.total),
    ]),
    "Subtotal: " + money(doc.subtotal) + " · IGV: " + money(doc.igv),
    "Total: " + money(doc.total),
  ];
}

function xml(value: string) {
  const escaped: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
  };
  return [...value]
    .map((char) => {
      const point = char.codePointAt(0)!;
      if (
        point === 9 ||
        point === 10 ||
        point === 13 ||
        (point >= 32 && point <= 0xd7ff) ||
        (point >= 0xe000 && point <= 0xfffd) ||
        point >= 0x10000
      ) {
        return escaped[char] ?? char;
      }
      return "\uFFFD";
    })
    .join("");
}
const nodo = (nombre: string, value: string) =>
  "<" + nombre + ">" + xml(value) + "</" + nombre + ">";

export function xmlPreparacion(doc: DocumentoPreparacion) {
  const items = doc.lineas.map(
    (linea) =>
      "    <Linea>" +
      nodo("Concepto", linea.nombre) +
      nodo("Unidad", linea.unidad) +
      nodo("Cantidad", decimal(linea.cantidad, 4)) +
      nodo("PrecioReferencia", decimal(linea.precio_unitario)) +
      nodo("Descuento", decimal(linea.descuento)) +
      nodo("Subtotal", decimal(linea.subtotal)) +
      nodo("IGV", decimal(linea.igv)) +
      nodo("Total", decimal(linea.total)) +
      "</Linea>",
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Preparacion xmlns="urn:sefting:preparacion-interna:1">',
    "  " + nodo("Aviso", avisoPreparacion),
    "  " +
      nodo("Referencia", doc.id) +
      nodo("TipoPrevisto", doc.tipo) +
      nodo("Estado", doc.estado) +
      nodo("Moneda", doc.moneda),
    ...(doc.fecha
      ? ["  " + nodo("FechaPreparacion", new Date(doc.fecha).toISOString())]
      : []),
    "  <Emisor>" +
      nodo("RUC", doc.emisor_ruc) +
      nodo("Nombre", doc.emisor_nombre) +
      nodo("Direccion", doc.emisor_direccion) +
      (doc.emisor_telefono ? nodo("Telefono", doc.emisor_telefono) : "") +
      (doc.emisor_email ? nodo("Correo", doc.emisor_email) : "") +
      "</Emisor>",
    "  <Receptor>" +
      nodo("TipoDocumento", doc.receptor_tipo) +
      nodo("Documento", doc.receptor_documento) +
      nodo("Nombre", doc.receptor_nombre) +
      "</Receptor>",
    "  <Pago>" +
      nodo("Forma", doc.forma_pago) +
      nodo("Saldo", decimal(doc.saldo_pendiente)) +
      (doc.vencimiento ? nodo("Vencimiento", doc.vencimiento) : "") +
      "</Pago>",
    "  <Lineas>",
    ...items,
    "  </Lineas>",
    "  " +
      nodo("Subtotal", decimal(doc.subtotal)) +
      nodo("IGV", decimal(doc.igv)) +
      nodo("Total", decimal(doc.total)),
    "</Preparacion>",
    "",
  ].join("\n");
}

export function muestraPreparacion(empresa: {
  ruc: string;
  nombre: string;
  direccion: string;
  telefono?: string;
  email?: string;
}): DocumentoPreparacion {
  const importes = { subtotal: 50, igv: 9, total: 59 };
  return {
    id: "MUESTRA-INTERNA",
    tipo: "03",
    estado: "muestra",
    fecha: null,
    emisor_ruc: empresa.ruc,
    emisor_nombre: empresa.nombre,
    emisor_direccion: empresa.direccion,
    emisor_telefono: empresa.telefono,
    emisor_email: empresa.email,
    receptor_tipo: "1",
    receptor_documento: "",
    receptor_nombre: "Cliente ficticio de demostración",
    forma_pago: "contado",
    saldo_pendiente: 0,
    vencimiento: null,
    moneda: "PEN",
    ...importes,
    lineas: [
      {
        nombre: "Servicio de cambio de aceite",
        unidad: "servicio",
        cantidad: 1,
        precio_unitario: 50,
        descuento: 0,
        ...importes,
      },
    ],
  };
}
