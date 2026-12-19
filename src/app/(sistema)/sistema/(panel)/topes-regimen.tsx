import Link from "next/link";
import type { requireAccess } from "@/lib/sistema/auth";
import { nombreRegimen } from "@/lib/sistema/regimen";
import { sol } from "@/lib/sistema/taller";
import { leerTopesRegimen, nombresTope } from "@/lib/sistema/topes-regimen";

const porcentaje = new Intl.NumberFormat("es-PE", {
  maximumFractionDigits: 1,
});

/**
 * Barra «Tope del régimen» del dashboard (PT-32.3): cuánto falta para cada tope confirmado por
 * el contador. Aviso desde el 80 % y alerta desde el 100 %; los cálculos los hace la base.
 */
export async function TopesRegimen({
  client,
  vista,
  admin,
}: {
  client: Awaited<ReturnType<typeof requireAccess>>["client"];
  vista: "demo" | "ruc";
  admin: boolean;
}) {
  const { data, error } = await client.rpc("topes_regimen_erp", {
    p_vista: vista,
  });
  const datos = error ? null : leerTopesRegimen(data);
  if (!datos) return null;
  const peor = datos.topes.some((t) => t.nivel === "alerta")
    ? "alerta"
    : datos.topes.some((t) => t.nivel === "aviso")
      ? "aviso"
      : null;

  return (
    <section
      className="erp-panel erp-card"
      aria-labelledby="topes-regimen-titulo"
    >
      <h3 id="topes-regimen-titulo">
        Tope del régimen · {nombreRegimen(datos.regimen)} · {datos.anio}
      </h3>
      {!datos.regimen ? (
        <p className="erp-muted">
          Registra el régimen de la empresa para vigilar sus topes.
          {admin && (
            <>
              {" "}
              <Link className="underline" href="/sistema/regimen">
                Ir a Régimen tributario
              </Link>
            </>
          )}
        </p>
      ) : datos.topes.length === 0 ? (
        <p className="erp-muted">
          No hay topes confirmados por el contador para {datos.anio}
          {datos.pendientes_confirmar > 0 &&
            ` (${datos.pendientes_confirmar} valor(es) por confirmar)`}
          .
          {admin && (
            <>
              {" "}
              <Link className="underline" href="/sistema/regimen">
                Cargar o confirmar parámetros
              </Link>
            </>
          )}
        </p>
      ) : (
        <>
          <ul className="space-y-3">
            {datos.topes.map((t) => (
              <li key={t.clave}>
                <div className="flex flex-wrap justify-between gap-2">
                  <span>{nombresTope[t.clave]}</span>
                  <span className="font-semibold">
                    {sol.format(t.acumulado)} de {sol.format(t.tope)} ·{" "}
                    {porcentaje.format(t.porcentaje)} %
                  </span>
                </div>
                <meter
                  className="w-full h-3"
                  min={0}
                  max={100}
                  low={80}
                  high={99.99}
                  optimum={0}
                  value={Math.min(t.porcentaje, 100)}
                  aria-label={`${nombresTope[t.clave]}: ${porcentaje.format(t.porcentaje)} % del tope`}
                />
                <p className="erp-muted text-sm">
                  {t.nivel === "alerta"
                    ? "Alerta: se alcanzó o superó el tope."
                    : t.nivel === "aviso"
                      ? `Aviso: pasó el 80 % del tope. Faltan ${sol.format(t.falta)}.`
                      : `Faltan ${sol.format(t.falta)}.`}
                </p>
              </li>
            ))}
          </ul>
          {peor && (
            <p className="erp-notice" role="alert">
              {peor === "alerta"
                ? "Se alcanzó un tope del régimen."
                : "Se acerca un tope del régimen."}{" "}
              Consulta al contador si corresponde cambiar de régimen.
            </p>
          )}
          <p className="erp-muted text-sm">
            {vista === "ruc"
              ? "Vista Declaración: cuenta solo ventas con comprobante emitido en SUNAT."
              : "Vista General: cuenta todas las ventas vigentes."}{" "}
            Topes confirmados por el contador
            {datos.pendientes_confirmar > 0 &&
              ` · ${datos.pendientes_confirmar} valor(es) por confirmar`}
            .
          </p>
        </>
      )}
    </section>
  );
}
