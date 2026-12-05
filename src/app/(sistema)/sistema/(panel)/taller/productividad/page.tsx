import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import { CostoHora } from "../orden/tareas-formularios";

type Fila = {
  mecanico_id: string;
  nombre: string;
  horas_registradas: number;
  tareas: number;
  horas_estandar: number;
  horas_reales: number;
  eficiencia: number | null;
  costo: number | null;
};
type Servicio = {
  producto_id: string | null;
  servicio: string;
  tareas: number;
  horas_estandar: number;
  horas_reales: number;
  eficiencia: number | null;
};
type Reporte = {
  mes: string;
  costo_hora: number | null;
  mecanicos: Fila[];
  servicios: Servicio[];
  tareas_sin_tiempo: number;
};

const horas = new Intl.NumberFormat("es-PE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const soles = new Intl.NumberFormat("es-PE", {
  style: "currency",
  currency: "PEN",
});

function mesActualLima() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

function eficiencia(valor: number | null) {
  return valor === null ? "—" : `${horas.format(Number(valor))} %`;
}

/** Reporte de productividad del taller (PT-22.3). Solo administración. */
export default async function Productividad({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const { client } = await requireAccess(true);
  const { mes: pedido } = await searchParams;
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(pedido ?? "")
    ? pedido!
    : mesActualLima();
  const { data, error } = await client.rpc("productividad_taller_erp", {
    p_mes: `${mes}-01`,
  });
  const r = data as Reporte | null;
  return (
    <>
      <Link href="/sistema/taller" className="underline">
        Taller y vehículos
      </Link>
      <h1>Productividad del taller</h1>
      <p className="erp-muted">
        Horas reales del cronómetro contra el tiempo estándar de las tareas
        terminadas en el mes. Más de 100 % es más rápido que el estándar. Si
        varios mecánicos trabajaron en una tarea, su tiempo estándar se reparte
        según el tiempo de cada uno.
      </p>
      <form className="erp-form flex flex-wrap items-end gap-2" method="get">
        <label>
          Mes
          <input type="month" name="mes" defaultValue={mes} required />
        </label>
        <button className="btn btn-outline">Ver</button>
      </form>
      {(error || !r) && (
        <p className="erp-notice" role="alert">
          {error?.code === "22023"
            ? `${error.message}.`
            : "No se pudo preparar el reporte."}
        </p>
      )}
      {r && (
        <>
          <section className="erp-panel erp-card">
            <h2>Por mecánico · {r.mes}</h2>
            {!r.mecanicos.length ? (
              <p className="erp-muted">Sin tiempos registrados en el mes.</p>
            ) : (
              <div className="erp-table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Mecánico</th>
                      <th>Tareas terminadas</th>
                      <th>Horas estándar</th>
                      <th>Horas reales</th>
                      <th>Eficiencia</th>
                      <th>Horas registradas en el mes</th>
                      {r.costo_hora !== null && <th>Mano de obra</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {r.mecanicos.map((m) => (
                      <tr key={m.mecanico_id}>
                        <td>{m.nombre}</td>
                        <td>{m.tareas}</td>
                        <td>{horas.format(Number(m.horas_estandar))}</td>
                        <td>{horas.format(Number(m.horas_reales))}</td>
                        <td>{eficiencia(m.eficiencia)}</td>
                        <td>{horas.format(Number(m.horas_registradas))}</td>
                        {r.costo_hora !== null && (
                          <td>{soles.format(Number(m.costo ?? 0))}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {r.tareas_sin_tiempo > 0 && (
              <p className="erp-muted text-sm">
                {r.tareas_sin_tiempo} tarea(s) terminada(s) sin tiempo
                registrado no entran en la eficiencia.
              </p>
            )}
          </section>
          <section className="erp-panel erp-card">
            <h2>Por servicio</h2>
            {!r.servicios.length ? (
              <p className="erp-muted">Sin tareas terminadas con tiempo.</p>
            ) : (
              <div className="erp-table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Servicio</th>
                      <th>Tareas</th>
                      <th>Horas estándar</th>
                      <th>Horas reales</th>
                      <th>Eficiencia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.servicios.map((s) => (
                      <tr key={s.producto_id ?? "libre"}>
                        <td>{s.servicio}</td>
                        <td>{s.tareas}</td>
                        <td>{horas.format(Number(s.horas_estandar))}</td>
                        <td>{horas.format(Number(s.horas_reales))}</td>
                        <td>{eficiencia(s.eficiencia)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="erp-panel erp-card">
            <h2>Costo de mano de obra</h2>
            <p className="erp-muted text-sm">
              {r.costo_hora === null
                ? "Sin costo por hora configurado: el reporte no calcula la mano de obra."
                : `Costo por hora: ${soles.format(Number(r.costo_hora))}.`}
            </p>
            <CostoHora costo={r.costo_hora} />
          </section>
        </>
      )}
    </>
  );
}
