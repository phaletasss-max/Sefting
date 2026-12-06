import Link from "next/link";
import type { requireAccess } from "@/lib/sistema/auth";
import { mediosAdelanto } from "@/lib/sistema/adelantos";
import { dateTime, sol } from "@/lib/sistema/taller";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

/**
 * Adelantos cobrados en un turno de caja (PT-28.1). Los de efectivo ya figuran como
 * ingreso del turno; los de tarjeta, transferencia o billetera solo se listan aquí.
 */
export async function AdelantosTurno({
  client,
  turno,
}: {
  client: Client;
  turno: string;
}) {
  const { data, error } = await client
    .from("adelantos_erp")
    .select("id,codigo,documento,cliente,importe,medio,referencia,registrado")
    .eq("turno_caja_id", turno)
    .order("registrado", { ascending: false })
    .limit(100);
  if (!error && !data?.length) return null;
  const total = (data ?? []).reduce(
    (s, a) => s + Math.round(a.importe * 100),
    0,
  );
  return (
    <section className="erp-panel erp-card" id="adelantos">
      <h2>Adelantos cobrados en el turno</h2>
      {error ? (
        <p className="erp-notice" role="alert">
          No se pudieron cargar los adelantos del turno.
        </p>
      ) : (
        <>
          <p>
            {data.length} adelantos · Total {sol.format(total / 100)}. Los de
            efectivo ya están en los ingresos del turno.
          </p>
          <ul className="space-y-2">
            {data.map((a) => (
              <li key={a.id}>
                <strong>
                  {a.codigo} · {sol.format(a.importe)} ·{" "}
                  {mediosAdelanto[a.medio as keyof typeof mediosAdelanto] ??
                    a.medio}
                </strong>
                <p>
                  {a.cliente} · {a.documento}
                  {a.referencia ? ` · ${a.referencia}` : ""} ·{" "}
                  {dateTime.format(new Date(a.registrado))}
                </p>
              </li>
            ))}
          </ul>
          <Link className="underline" href="/sistema/ventas/adelantos">
            Ver todos los adelantos
          </Link>
        </>
      )}
    </section>
  );
}
