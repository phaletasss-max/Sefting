import Link from "next/link";
import { z } from "zod";
import type { requireAccess } from "@/lib/sistema/auth";
import { sol } from "@/lib/sistema/taller";

const indicadores = z.object({
  ventas_mes: z.number(),
  ventas_mes_anterior: z.number(),
  ventas_anio: z.number(),
  cobros_mes: z.number(),
  saldo_pendiente: z.number(),
});

const tarjetas = [
  ["ventas_mes", "Ventas del mes"],
  ["ventas_mes_anterior", "Ventas del mes anterior"],
  ["ventas_anio", "Ventas acumuladas del año"],
  ["cobros_mes", "Cobros del mes"],
  ["saldo_pendiente", "Saldo total por cobrar"],
] as const;

const porcentaje = new Intl.NumberFormat("es-PE", {
  style: "percent",
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});

export async function VentasIndicadores({
  client,
}: {
  client: Awaited<ReturnType<typeof requireAccess>>["client"];
}) {
  const { data, error } = await client.rpc("indicadores_ventas_taller");
  const resumen = indicadores.safeParse(data);
  const comparacion =
    resumen.success && resumen.data.ventas_mes_anterior > 0
      ? porcentaje.format(
          resumen.data.ventas_mes / resumen.data.ventas_mes_anterior - 1,
        )
      : null;

  return (
    <section
      className="erp-panel erp-card mb-5"
      aria-labelledby="ventas-titulo"
    >
      <div className="erp-section-header">
        <div>
          <h2 id="ventas-titulo">Ventas y cobros</h2>
          <p className="erp-muted">Ventas con IGV. Periodos en hora de Lima.</p>
        </div>
        <Link href="/sistema/ventas" className="btn btn-outline">
          Ver ventas
        </Link>
        <Link className="btn btn-outline" href="/sistema/cxc">
          Cuentas por cobrar
        </Link>
      </div>
      {error || !resumen.success ? (
        <p className="erp-notice" role="status">
          Los indicadores de ventas y cobros no están disponibles.
        </p>
      ) : (
        <dl className="erp-grid">
          {tarjetas.map(([clave, etiqueta]) => (
            <div key={clave} className="erp-panel erp-card">
              <dt>{etiqueta}</dt>
              <dd className="text-2xl font-semibold">
                {sol.format(resumen.data[clave])}
              </dd>
              {clave === "ventas_mes" && comparacion && (
                <dd className="erp-muted">
                  {comparacion} frente al mes anterior
                </dd>
              )}
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
