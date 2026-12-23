/**
 * Genera un libro de Excel (.xlsx) mínimo, sin dependencias: varias hojas, texto y números,
 * primera fila en negrita y fija. Con «formatos» las columnas salen con separador de miles o
 * como fecha real de Excel; con «filtro», con autofiltro. El ZIP se arma sin compresión (método «stored»), que Excel admite.
 */

export type Celda = string | number | null;
export type FormatoCelda = "texto" | "numero" | "dinero" | "fecha";
export type Hoja = {
  nombre: string;
  filas: Celda[][];
  anchos?: number[];
  /** Formato por columna. «fecha» convierte AAAA-MM-DD en fecha de Excel. */
  formatos?: (FormatoCelda | undefined)[];
  /** Filas en negrita además del encabezado (índices desde 0), por ejemplo los totales. */
  negritas?: number[];
  /** Autofiltro sobre el encabezado; «filtroHasta» deja fuera las filas de totales. */
  filtro?: boolean;
  filtroHasta?: number;
};

const xml = (texto: string) =>
  texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // Excel rechaza caracteres de control fuera de tabulador y saltos de línea.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

function columna(indice: number) {
  let nombre = "";
  for (let n = indice + 1; n > 0; n = Math.floor((n - 1) / 26))
    nombre = String.fromCharCode(65 + ((n - 1) % 26)) + nombre;
  return nombre;
}

/** Número de serie de Excel de una fecha AAAA-MM-DD, o null si no lo es. */
function serieFecha(valor: Celda) {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor))
    return null;
  const ms = Date.parse(`${valor}T00:00:00Z`);
  return Number.isNaN(ms) ? null : Math.round(ms / 86_400_000) + 25_569;
}

// Índices de cellXfs en styles.xml: 0 normal, 1 negrita, 2 dinero, 3 fecha, 4 dinero en negrita.
function hojaXml(hoja: Hoja) {
  const { filas, anchos, formatos, filtro } = hoja;
  const negritas = new Set(hoja.negritas);
  const columnas = filas[0]?.length ?? 0;
  const ultima = hoja.filtroHasta ?? filas.length;
  const vista = filas.length
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : "";
  const auto =
    filtro && columnas > 0
      ? `<autoFilter ref="A1:${columna(columnas - 1)}${Math.max(ultima, 1)}"/>`
      : "";
  const cols = anchos?.length
    ? `<cols>${anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
    : "";
  const cuerpo = filas
    .map((fila, f) => {
      const celdas = fila
        .map((valor, c) => {
          if (valor === null || valor === "") return "";
          const ref = `${columna(c)}${f + 1}`;
          const formato = f > 0 ? formatos?.[c] : undefined;
          const serie = formato === "fecha" ? serieFecha(valor) : null;
          if (serie !== null) return `<c r="${ref}" s="3"><v>${serie}</v></c>`;
          const negrita = f === 0 || negritas.has(f);
          const dinero = formato === "dinero" && typeof valor === "number";
          const s = dinero ? (negrita ? 4 : 2) : negrita ? 1 : 0;
          const estilo = s ? ` s="${s}"` : "";
          return typeof valor === "number" && Number.isFinite(valor)
            ? `<c r="${ref}"${estilo}><v>${valor}</v></c>`
            : `<c r="${ref}" t="inlineStr"${estilo}><is><t xml:space="preserve">${xml(String(valor))}</t></is></c>`;
        })
        .join("");
      return `<row r="${f + 1}">${celdas}</row>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${vista}${cols}<sheetData>${cuerpo}</sheetData>${auto}</worksheet>`;
}

const tablaCrc = (() => {
  const tabla = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabla[n] = c >>> 0;
  }
  return tabla;
})();

function crc32(datos: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of datos) crc = tablaCrc[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(
  archivos: { nombre: string; contenido: string }[],
): Uint8Array<ArrayBuffer> {
  const codificador = new TextEncoder();
  const locales: Uint8Array[] = [];
  const centrales: Uint8Array[] = [];
  let desplazamiento = 0;
  for (const archivo of archivos) {
    const nombre = codificador.encode(archivo.nombre);
    const datos = codificador.encode(archivo.contenido);
    const crc = crc32(datos);
    const local = new Uint8Array(30 + nombre.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, 0x0800, true); // nombres en UTF-8
    l.setUint16(8, 0, true); // sin compresión
    l.setUint32(14, crc, true);
    l.setUint32(18, datos.length, true);
    l.setUint32(22, datos.length, true);
    l.setUint16(26, nombre.length, true);
    local.set(nombre, 30);
    const central = new Uint8Array(46 + nombre.length);
    const c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, datos.length, true);
    c.setUint32(24, datos.length, true);
    c.setUint16(28, nombre.length, true);
    c.setUint32(42, desplazamiento, true);
    central.set(nombre, 46);
    locales.push(local, datos);
    centrales.push(central);
    desplazamiento += local.length + datos.length;
  }
  const tamanoCentral = centrales.reduce((s, x) => s + x.length, 0);
  const fin = new Uint8Array(22);
  const f = new DataView(fin.buffer);
  f.setUint32(0, 0x06054b50, true);
  f.setUint16(8, archivos.length, true);
  f.setUint16(10, archivos.length, true);
  f.setUint32(12, tamanoCentral, true);
  f.setUint32(16, desplazamiento, true);
  const partes = [...locales, ...centrales, fin];
  const salida = new Uint8Array(partes.reduce((s, x) => s + x.length, 0));
  let i = 0;
  for (const parte of partes) {
    salida.set(parte, i);
    i += parte.length;
  }
  return salida;
}

/** Nombre de hoja válido para Excel: sin / \ ? * [ ] : y hasta 31 caracteres. */
const nombreHoja = (nombre: string) =>
  nombre.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Hoja";

export function crearXlsx(hojas: Hoja[]): Uint8Array<ArrayBuffer> {
  if (!hojas.length) throw new Error("El libro necesita al menos una hoja.");
  const ns = "http://schemas.openxmlformats.org";
  return zip([
    {
      nombre: "[Content_Types].xml",
      contenido: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    },
    {
      nombre: "_rels/.rels",
      contenido: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      nombre: "xl/workbook.xml",
      contenido: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${hojas.map((h, i) => `<sheet name="${xml(nombreHoja(h.nombre))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    },
    {
      nombre: "xl/_rels/workbook.xml.rels",
      contenido: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships">${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${hojas.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    {
      nombre: "xl/styles.xml",
      contenido: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${ns}/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`,
    },
    ...hojas.map((hoja, i) => ({
      nombre: `xl/worksheets/sheet${i + 1}.xml`,
      contenido: hojaXml(hoja),
    })),
  ]);
}
