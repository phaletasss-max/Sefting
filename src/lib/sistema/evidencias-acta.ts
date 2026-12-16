import "server-only";
import type { requireAccess } from "./auth";
import type { Firmante, VistaEvidencia } from "./evidencias";
import { fotoParaPdf } from "./evidencias-servidor";
import {
  evidenciaVacia,
  type EvidenciaPdf,
  type FotoPdf,
} from "./evidencias-pdf";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

async function descargar(client: Client, ruta: string) {
  const { data, error } = await client.storage
    .from("evidencias")
    .download(ruta);
  return error || !data ? null : new Uint8Array(await data.arrayBuffer());
}

/** Fotos que caben en un acta impresa. */
export const MAX_FOTOS_ACTA = 30;

/** Falta evidencia en el documento que se va a firmar (modo estricto). */
export class EvidenciaIncompleta extends Error {}

/**
 * Evidencia digital para imprimir un acta: sus firmas en pantalla y las fotos vigentes. Lo que no se pueda
 * descargar se omite y el acta conserva la línea para firmar en papel.
 * En modo estricto (documento que se presenta para firmar, PT-20) nada se omite: si falta una
 * consulta, una foto o una firma, o hay más fotos de las que caben, lanza EvidenciaIncompleta.
 */
export async function evidenciaParaPdf(
  client: Client,
  visita: string,
  tipo: "ingreso" | "salida",
  estricto = false,
): Promise<EvidenciaPdf> {
  const exigir = (ok: unknown, mensaje: string) => {
    if (estricto && !ok) throw new EvidenciaIncompleta(mensaje);
  };
  const acta = await client
    .from("actas")
    .select("id")
    .eq("visita_id", visita)
    .eq("tipo", tipo)
    .maybeSingle();
  exigir(!acta.error && acta.data, "No se pudo consultar el acta.");
  if (acta.error || !acta.data) return evidenciaVacia;
  const firmas = await client
    .from("firmas_acta")
    .select("firmante,nombre,ruta,registrada")
    .eq("acta_id", acta.data.id)
    .is("anulada", null);
  exigir(!firmas.error, "No se pudo consultar las firmas del acta.");
  if (firmas.error) return evidenciaVacia;
  const resultado: EvidenciaPdf = { firmas: {}, fotos: [] };
  // Fotos: el acta de ingreso lleva las del ingreso; la de salida, ingreso y salida.
  const fotos = await client
    .from("fotos_visita")
    .select("momento,tipo,nota,ruta")
    .eq("visita_id", visita)
    .is("anulada", null)
    .in("momento", tipo === "ingreso" ? ["ingreso"] : ["ingreso", "salida"])
    .order("registrada")
    .limit(estricto ? MAX_FOTOS_ACTA + 1 : MAX_FOTOS_ACTA);
  exigir(!fotos.error, "No se pudo consultar las fotos de la visita.");
  exigir(
    (fotos.data ?? []).length <= MAX_FOTOS_ACTA,
    `El acta admite hasta ${MAX_FOTOS_ACTA} fotos; anula las que sobren antes de firmar.`,
  );
  const reducidas = await Promise.all(
    (fotos.data ?? []).map(async (f): Promise<FotoPdf | null> => {
      const original = await descargar(client, f.ruta as string);
      const jpg = original
        ? await fotoParaPdf(original).catch(() => null)
        : null;
      return jpg
        ? {
            momento: f.momento as FotoPdf["momento"],
            tipo: f.tipo as VistaEvidencia,
            nota: f.nota as string | null,
            jpg,
          }
        : null;
    }),
  );
  exigir(
    reducidas.every((f) => f !== null),
    "No se pudo incluir una de las fotos en el documento; vuelve a intentarlo.",
  );
  resultado.fotos = reducidas.filter((f): f is FotoPdf => f !== null);
  await Promise.all(
    (firmas.data ?? []).map(async (f) => {
      const png = await descargar(client, f.ruta as string);
      exigir(
        png,
        "No se pudo incluir una de las firmas en el documento; vuelve a intentarlo.",
      );
      if (png)
        resultado.firmas[f.firmante as Firmante] = {
          png,
          nombre: f.nombre as string,
          registrada: f.registrada as string,
        };
    }),
  );
  return resultado;
}
