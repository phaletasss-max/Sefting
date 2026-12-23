import { randomUUID } from "node:crypto";
import Link from "next/link";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { tiposAsiento, type TipoAsiento } from "@/lib/sistema/contabilidad";
import { nombrePeriodo } from "@/lib/sistema/regimen";
import { sol } from "@/lib/sistema/taller";
import { leerCuentas, leerPeriodo, type Parametros } from "../datos";
import { FormularioAnularAsiento, FormularioAsiento } from "../formularios";
import { EncabezadoContable, ErrorContable, FormularioPeriodo } from "../nav";

const n = z.coerce.number();
const asientos = z.array(
  z.object({
    id: z.uuid(),
    numero: n,
    fecha: z.string(),
    tipo: z.enum(Object.keys(tiposAsiento) as [TipoAsiento, ...TipoAsiento[]]),
    glosa: z.string(),
    anulado: z.string().nullable(),
    motivo_anulacion: z.string().nullable(),
    asientos_manuales_lineas_erp: z
      .array(z.object({ orden: n, cuenta: z.string(), debe: n, haber: n }))
      .transform((l) => l.sort((a, b) => a.orden - b.orden)),
  }),
);
const campos =
  "id,numero,fecha,tipo,glosa,anulado,motivo_anulacion,asientos_manuales_lineas_erp(orden,cuenta,debe,haber)";

export default async function Asientos({
  searchParams,
}: {
  searchParams: Parametros;
}) {
  const { client } = await requireAccess(true);
  const { periodo, actual, repetir } = await leerPeriodo(searchParams);
  const [anio, mes] = periodo.split("-").map(Number);
  const ultimo = `${periodo}-${new Date(Date.UTC(anio, mes, 0)).getUTCDate()}`;
  const modelo = z.uuid().safeParse(repetir);
  const [lista, origen, cuentas] = await Promise.all([
    client
      .from("asientos_manuales_erp")
      .select(campos)
      .gte("fecha", `${periodo}-01`)
      .lte("fecha", ultimo)
      .order("numero", { ascending: false })
      .limit(500),
    modelo.success
      ? client
          .from("asientos_manuales_erp")
          .select(campos)
          .eq("id", modelo.data)
      : null,
    leerCuentas(client),
  ]);
  const filas = asientos.safeParse(lista.data);
  const copia = asientos.safeParse(origen?.data).data?.[0];
  const nombre = (codigo: string) =>
    cuentas.find((c) => c.codigo === codigo)?.nombre ?? "";
  return (
    <>
      <EncabezadoContable
        seccion="asientos"
        titulo="Asientos manuales"
        descripcion="Lo que no nace de una operación: apertura, planilla, depreciación, provisiones, impuestos y ajustes."
        periodo={periodo}
      >
        <FormularioPeriodo periodo={periodo} actual={actual} />
      </EncabezadoContable>
      <Desplegable
        key={copia?.id ?? "nuevo"}
        etiqueta="Nuevo asiento"
        primario
        panel
        abierto={Boolean(copia)}
        className="mb-5"
      >
        <FormularioAsiento
          intento={randomUUID()}
          fecha={ultimo}
          cuentas={cuentas.filter((c) => c.activa)}
          inicial={
            copia && {
              tipo: copia.tipo,
              glosa: copia.glosa,
              lineas: copia.asientos_manuales_lineas_erp.map((l) => ({
                cuenta: l.cuenta,
                debe: l.debe ? l.debe.toFixed(2) : "",
                haber: l.haber ? l.haber.toFixed(2) : "",
              })),
            }
          }
        />
      </Desplegable>
      {!filas.success ? (
        <ErrorContable />
      ) : filas.data.length === 0 ? (
        <p>Sin asientos manuales en {nombrePeriodo(periodo)}.</p>
      ) : (
        filas.data.map((a) => (
          <section
            key={a.id}
            id={`a-${a.id}`}
            className="erp-panel erp-card mb-4"
          >
            <header className="erp-section-header">
              <div>
                <h2>
                  AM-{a.numero} · {a.glosa}
                </h2>
                <p className="erp-muted text-sm">
                  {a.fecha.split("-").reverse().join("/")} ·{" "}
                  {tiposAsiento[a.tipo]}
                  {a.anulado && ` · Anulado: ${a.motivo_anulacion}`}
                </p>
              </div>
              <div className="erp-barra">
                <Link
                  className="btn btn-outline"
                  href={`/sistema/contabilidad/asientos?periodo=${periodo}&repetir=${a.id}`}
                >
                  Repetir
                </Link>
                {!a.anulado && <FormularioAnularAsiento id={a.id} />}
              </div>
            </header>
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Cuenta</th>
                    <th scope="col" className="erp-num">
                      Debe
                    </th>
                    <th scope="col" className="erp-num">
                      Haber
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {a.asientos_manuales_lineas_erp.map((l) => (
                    <tr key={l.orden}>
                      <td>
                        {l.cuenta} · {nombre(l.cuenta)}
                      </td>
                      <td className="erp-num">
                        {l.debe ? sol.format(l.debe) : ""}
                      </td>
                      <td className="erp-num">
                        {l.haber ? sol.format(l.haber) : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}
    </>
  );
}
