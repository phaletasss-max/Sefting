import "server-only";
import type { requireAccess } from "./auth";
import type { Firmante } from "./evidencias";
import { evidenciaVacia, type EvidenciaPdf } from "./evidencias-pdf";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

async function descargar(client: Client, ruta: string) {
  const { data, error } = await client.storage
    .from("evidencias")
    .download(ruta);
  return error || !data ? null : new Uint8Array(await data.arrayBuffer());
}

/**
 * Evidencia digital para imprimir un acta: sus firmas en pantalla vigentes. Lo que no se pueda
 * descargar se omite y el acta conserva la línea para firmar en papel.
 */
export async function evidenciaParaPdf(
  client: Client,
  visita: string,
  tipo: "ingreso" | "salida",
): Promise<EvidenciaPdf> {
  const acta = await client
    .from("actas")
    .select("id")
    .eq("visita_id", visita)
    .eq("tipo", tipo)
    .maybeSingle();
  if (acta.error || !acta.data) return evidenciaVacia;
  const firmas = await client
    .from("firmas_acta")
    .select("firmante,nombre,ruta,registrada")
    .eq("acta_id", acta.data.id)
    .is("anulada", null);
  if (firmas.error) return evidenciaVacia;
  const resultado: EvidenciaPdf = { firmas: {} };
  await Promise.all(
    (firmas.data ?? []).map(async (f) => {
      const png = await descargar(client, f.ruta as string);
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
