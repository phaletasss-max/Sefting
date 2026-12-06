import Link from "next/link";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import type { requireAccess } from "@/lib/sistema/auth";
import { FormularioFusion } from "./fusion";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

const candidato = z.object({
  id: z.uuid(),
  nombre: z.string(),
  documento: z.string().nullable(),
  telefono: z.string().nullable(),
  vehiculos: z.coerce.number(),
  visitas: z.coerce.number(),
  mismo_documento: z.boolean(),
});

/** Aviso de un cliente ya fusionado: su historial está en el cliente conservado. */
export async function AvisoFusionado({
  client,
  conservado,
}: {
  client: Client;
  conservado: string;
}) {
  const { data } = await client
    .from("clientes")
    .select("id,nombre")
    .eq("id", conservado)
    .maybeSingle();
  return (
    <p className="erp-notice" role="status">
      Este cliente se fusionó en{" "}
      <Link className="underline" href={`/sistema/clientes/${conservado}`}>
        {data?.nombre ?? "otro cliente"}
      </Link>
      ; su historial está allí.
    </p>
  );
}

/** Fusión de duplicados (PT-15.1): buscar candidatos y fusionarlos en este cliente. */
export async function SeccionFusion({
  client,
  cliente,
  termino,
}: {
  client: Client;
  cliente: string;
  termino: string;
}) {
  const { data, error } = await client.rpc("buscar_duplicados_cliente", {
    p_cliente: cliente,
    p_termino: termino,
  });
  const candidatos = z.array(candidato).safeParse(data ?? []);
  return (
    <section className="erp-panel erp-card" id="fusion">
      <h2>Clientes duplicados</h2>
      <p className="erp-muted text-sm">
        Si este cliente está registrado dos veces, fusiona el duplicado aquí:
        este cliente se conserva y recibe todo el historial del otro.
      </p>
      <Desplegable etiqueta="Fusionar un duplicado" abierto={!!termino}>
        <form
          method="get"
          action={`/sistema/clientes/${cliente}#fusion`}
          className="erp-form flex flex-wrap items-end gap-2"
        >
          <label>
            Buscar por nombre o documento
            <input name="duplicado" defaultValue={termino} maxLength={80} />
          </label>
          <button className="btn btn-outline">Buscar</button>
        </form>
        {error || !candidatos.success ? (
          <p role="alert" className="erp-notice">
            No se pudieron buscar duplicados.
          </p>
        ) : !candidatos.data.length ? (
          <p className="erp-muted">
            {termino
              ? "No hay otros clientes con esa búsqueda."
              : "No hay clientes con el mismo documento o nombre. Busca por nombre o documento."}
          </p>
        ) : (
          <FormularioFusion conservar={cliente} candidatos={candidatos.data} />
        )}
      </Desplegable>
    </section>
  );
}
