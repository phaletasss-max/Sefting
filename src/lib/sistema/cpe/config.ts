/**
 * Configuración de la emisión electrónica. Todo se lee de variables de entorno del servidor;
 * el token nunca se devuelve ni se muestra.
 *
 *   CPE_PROVEEDOR          simulado | pse            (sin valor: emisión desactivada)
 *   CPE_AMBIENTE           pruebas | produccion      (simulado siempre es pruebas)
 *   CPE_API_URL            URL https de la API del PSE/OSE (formato JSON estilo Nubefact)
 *   CPE_API_TOKEN          token que entrega el proveedor
 *   CPE_SERIE_FACTURA      p. ej. F001
 *   CPE_SERIE_BOLETA       p. ej. B001
 *   CPE_SERIE_NC_FACTURA   serie de notas de crédito de facturas, p. ej. FC01
 *   CPE_SERIE_NC_BOLETA    serie de notas de crédito de boletas, p. ej. BC01
 *   CPE_PRIMER_NUMERO      correlativo inicial si la serie aún no existe en el ERP (por defecto 1)
 */

export type ConfigCpe = {
  proveedor: "simulado" | "pse";
  ambiente: "pruebas" | "produccion";
  url: string | null;
  token: string | null;
  series: { factura: string; boleta: string };
  seriesNota: { factura: string; boleta: string };
  primerNumero: number;
};

export type EstadoConfigCpe =
  | { listo: true; config: ConfigCpe; avisos: string[] }
  | { listo: false; faltantes: string[]; avisos: string[] };

type Entorno = Readonly<Record<string, string | undefined>>;

export function leerConfigCpe(env: Entorno = process.env): EstadoConfigCpe {
  const faltantes: string[] = [];
  const avisos: string[] = [];
  const proveedor = env.CPE_PROVEEDOR?.trim();
  if (proveedor !== "simulado" && proveedor !== "pse")
    faltantes.push(
      "CPE_PROVEEDOR: indica «simulado» para probar o «pse» para conectar tu proveedor.",
    );

  const ambienteBruto = env.CPE_AMBIENTE?.trim() || "pruebas";
  let ambiente: ConfigCpe["ambiente"] = "pruebas";
  if (ambienteBruto === "produccion") ambiente = "produccion";
  else if (ambienteBruto !== "pruebas")
    faltantes.push("CPE_AMBIENTE: usa «pruebas» o «produccion».");
  if (proveedor === "simulado" && ambiente === "produccion") {
    ambiente = "pruebas";
    avisos.push("El modo simulado siempre trabaja en el ambiente de pruebas.");
  }

  let url: string | null = null;
  const token = env.CPE_API_TOKEN?.trim() || null;
  if (proveedor === "pse") {
    try {
      const u = new URL(env.CPE_API_URL?.trim() ?? "");
      if (u.protocol !== "https:" || u.username || u.password || u.hash)
        throw new Error();
      url = u.href;
    } catch {
      faltantes.push(
        "CPE_API_URL: dirección https de la API que te dio el proveedor.",
      );
    }
    if (!token || !/^[A-Za-z0-9._~+/=-]{8,512}$/.test(token))
      faltantes.push("CPE_API_TOKEN: token de acceso del proveedor.");
  }

  const factura = (env.CPE_SERIE_FACTURA?.trim() || "F001").toUpperCase();
  const boleta = (env.CPE_SERIE_BOLETA?.trim() || "B001").toUpperCase();
  if (!/^F[A-Z0-9]{3}$/.test(factura))
    faltantes.push(
      "CPE_SERIE_FACTURA: cuatro caracteres que empiecen con F (p. ej. F001).",
    );
  if (!/^B[A-Z0-9]{3}$/.test(boleta))
    faltantes.push(
      "CPE_SERIE_BOLETA: cuatro caracteres que empiecen con B (p. ej. B001).",
    );
  const notaFactura = (
    env.CPE_SERIE_NC_FACTURA?.trim() || "FC01"
  ).toUpperCase();
  const notaBoleta = (env.CPE_SERIE_NC_BOLETA?.trim() || "BC01").toUpperCase();
  if (!/^F[A-Z0-9]{3}$/.test(notaFactura) || notaFactura === factura)
    faltantes.push(
      "CPE_SERIE_NC_FACTURA: serie propia de notas de crédito que empiece con F (p. ej. FC01).",
    );
  if (!/^B[A-Z0-9]{3}$/.test(notaBoleta) || notaBoleta === boleta)
    faltantes.push(
      "CPE_SERIE_NC_BOLETA: serie propia de notas de crédito que empiece con B (p. ej. BC01).",
    );
  if (!env.CPE_SERIE_FACTURA || !env.CPE_SERIE_BOLETA)
    avisos.push(
      "Se usan las series F001 y B001 por defecto. Confírmalas con tu contador.",
    );

  const primerNumero = Number(env.CPE_PRIMER_NUMERO?.trim() || "1");
  if (
    !Number.isInteger(primerNumero) ||
    primerNumero < 1 ||
    primerNumero > 99_999_999
  )
    faltantes.push("CPE_PRIMER_NUMERO: número entero desde 1.");

  if (!/^\d{4}$/.test(env.CPE_ESTABLECIMIENTO?.trim() ?? ""))
    faltantes.push(
      "CPE_ESTABLECIMIENTO: código de 4 dígitos del establecimiento en SUNAT (p. ej. 0000).",
    );
  if (!env.SUPABASE_SERVICE_ROLE_KEY)
    faltantes.push(
      "SUPABASE_SERVICE_ROLE_KEY: necesaria para registrar la respuesta de SUNAT de forma segura.",
    );

  if (faltantes.length) return { listo: false, faltantes, avisos };
  return {
    listo: true,
    avisos,
    config: {
      proveedor: proveedor as ConfigCpe["proveedor"],
      ambiente,
      url,
      token: proveedor === "pse" ? token : null,
      series: { factura, boleta },
      seriesNota: { factura: notaFactura, boleta: notaBoleta },
      primerNumero,
    },
  };
}
