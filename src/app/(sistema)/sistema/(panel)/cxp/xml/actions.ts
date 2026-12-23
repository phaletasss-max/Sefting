"use server";
import { requireAccess } from "@/lib/sistema/auth";
import { empresaErp } from "@/lib/sistema/empresa";
import {
  leerFacturaXml,
  maximoXml,
  revisarFactura,
  type FacturaXml,
} from "@/lib/sistema/factura-xml";

export type EstadoXml = {
  error?: string;
  factura?: FacturaXml;
  proveedor?: string;
  bloqueos?: string[];
  avisos?: string[];
};

/** Lee el XML y comprueba si ya está registrado. No guarda el archivo ni crea nada. */
export async function leerXml(
  _previo: EstadoXml,
  form: FormData,
): Promise<EstadoXml> {
  const { client } = await requireAccess(true);
  const archivo = form.get("archivo");
  if (!(archivo instanceof File) || !archivo.size)
    return { error: "Elige el archivo XML de la factura." };
  if (archivo.size > maximoXml) return { error: "El archivo supera 1 MB." };
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  // Muchos XML de SUNAT vienen en ISO-8859-1: se respeta lo que declara el archivo.
  const inicio = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const latino = /encoding=["'](?:iso-8859-1|windows-1252)["']/i.test(inicio);
  const r = leerFacturaXml(
    new TextDecoder(latino ? "windows-1252" : "utf-8").decode(bytes),
  );
  if ("error" in r) return { error: r.error };
  const f = r.factura;
  const [serie, numero] = f.documento.split("-");
  const patron = `%${serie}-%${Number(numero)}%`;
  const [empresa, proveedor, compras, cuentas] = await Promise.all([
    empresaErp(client),
    client
      .from("proveedores_erp")
      .select("id")
      .eq("ruc", f.emisorRuc)
      .maybeSingle(),
    client
      .from("compras_erp")
      .select("referencia_proveedor,proveedor_id,proveedor_nombre")
      .ilike("referencia_proveedor", patron)
      .is("anulada", null)
      .limit(100),
    client
      .from("resumen_cxp_manual_erp")
      .select("documento,proveedor_id,acreedor")
      .ilike("documento", patron)
      .is("anulada", null)
      .limit(100),
  ]);
  if (proveedor.error || compras.error || cuentas.error)
    return {
      error: "No se pudo comprobar si la factura ya existe. Reintenta.",
    };
  const id = proveedor.data?.id as string | undefined;
  const mismo = (doc: string | null, dueno: string | null, nombre: string) => {
    const m = /([A-Z0-9]{4})\s*-\s*0*(\d{1,8})(?!\d)/i.exec(doc ?? "");
    return (
      !!m &&
      m[1].toUpperCase() === serie &&
      Number(m[2]) === Number(numero) &&
      (dueno
        ? dueno === id
        : nombre.trim().toLowerCase() === f.emisor.toLowerCase())
    );
  };
  const repetida =
    compras.data.some((c) =>
      mismo(c.referencia_proveedor, c.proveedor_id, c.proveedor_nombre),
    ) ||
    cuentas.data.some((c) => mismo(c.documento, c.proveedor_id, c.acreedor));
  return {
    factura: f,
    proveedor: id,
    ...revisarFactura(f, { ruc: empresa?.ruc ?? null, repetida }),
  };
}
