export const tiposDocumento = {
  constancia: "Constancia interna",
  boleta: "Borrador de boleta",
  factura: "Borrador de factura",
} as const;

export type DocumentoServicio = {
  id: string;
  visita_id: string;
  tipo: keyof typeof tiposDocumento;
  estado: "interno" | "borrador";
  creado: string;
  placa: string;
  receptor: string;
  documento: string | null;
  detalle: string;
  subtotal: number;
  impuesto: number;
  total: number;
};

export const columnasDocumento =
  "id,visita_id,tipo,estado,creado,placa,receptor,documento,detalle,subtotal,impuesto,total";

export const codigoDocumento = (id: string) => "DOC-" + id.toUpperCase();

export function avisoDocumento(estado: DocumentoServicio["estado"]) {
  return estado === "interno"
    ? "Documento interno sin validez tributaria"
    : "Borrador sin validez tributaria";
}

function xml(value: string) {
  const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
  };
  return [...value]
    .map((char) => {
      const point = char.codePointAt(0)!;
      const valid =
        point === 9 ||
        point === 10 ||
        point === 13 ||
        (point >= 32 && point <= 0xd7ff) ||
        (point >= 0xe000 && point <= 0xfffd) ||
        point >= 0x10000;
      return valid ? (entities[char] ?? char) : "\uFFFD";
    })
    .join("");
}

export function documentoXml(doc: DocumentoServicio) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<DocumentoServicio xmlns="urn:sefting:documento-interno:1" moneda="PEN">
  <Emisor>Sefting</Emisor>
  <Referencia>${codigoDocumento(doc.id)}</Referencia>
  <Tipo>${doc.tipo}</Tipo>
  <Estado>${doc.estado}</Estado>
  <Aviso>${avisoDocumento(doc.estado)}</Aviso>
  <FechaRegistro>${new Date(doc.creado).toISOString()}</FechaRegistro>
  <Visita>${doc.visita_id}</Visita>
  <Placa>${xml(doc.placa)}</Placa>
  <Receptor>
    <Nombre>${xml(doc.receptor)}</Nombre>
    <Documento>${xml(doc.documento ?? "")}</Documento>
  </Receptor>
  <DetalleServicio>${xml(doc.detalle)}</DetalleServicio>
  <Subtotal>${Number(doc.subtotal).toFixed(2)}</Subtotal>
  <Impuesto>${Number(doc.impuesto).toFixed(2)}</Impuesto>
  <Total>${Number(doc.total).toFixed(2)}</Total>
</DocumentoServicio>
`;
}
