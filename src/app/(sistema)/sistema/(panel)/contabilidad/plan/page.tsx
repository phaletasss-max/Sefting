import { z } from "zod";
import { FilaEditable } from "@/components/sistema/desplegable";
import { TablaDatos } from "@/components/sistema/tabla-datos";
import { requireAccess } from "@/lib/sistema/auth";
import { leerCuentas } from "../datos";
import {
  FormularioCuentaContable,
  FormularioCuentaOperacion,
  FormularioRegla,
} from "../formularios";
import { EncabezadoContable, ErrorContable } from "../nav";

const operaciones = z.array(
  z.object({ clave: z.string(), descripcion: z.string(), cuenta: z.string() }),
);
const reglas = z.array(
  z.object({
    id: z.string(),
    patron: z.string(),
    naturaleza: z.string(),
    cuenta: z.string(),
    activa: z.boolean(),
  }),
);

export default async function Plan() {
  const { client } = await requireAccess(true);
  const [cuentas, o, r] = await Promise.all([
    leerCuentas(client),
    client
      .from("cuentas_operacion")
      .select("clave,descripcion,cuenta")
      .order("orden"),
    client
      .from("reglas_contables")
      .select("id,patron,naturaleza,cuenta,activa")
      .order("patron")
      .limit(500),
  ]);
  const ops = operaciones.safeParse(o.data);
  const rs = reglas.safeParse(r.data);
  const activas = cuentas.filter((c) => c.activa);
  const nombre = (codigo: string) =>
    cuentas.find((c) => c.codigo === codigo)?.nombre ?? "";
  return (
    <>
      <EncabezadoContable
        seccion="plan"
        titulo="Plan de cuentas"
        descripcion="Cuentas, qué cuenta usa cada operación y reglas de clasificación automática."
      />
      {!cuentas.length || !ops.success || !rs.success ? (
        <ErrorContable />
      ) : (
        <>
          <p className="erp-notice mb-5" role="note">
            El plan inicial se basa en el PCGE y es un punto de partida: el
            contador debe confirmar los códigos. Los cambios afectan los meses
            abiertos; los cerrados conservan su copia.
          </p>
          <section className="erp-panel erp-card mb-5">
            <h2>Cuentas</h2>
            <p className="erp-muted text-sm">
              Para cambiar el nombre o desactivar una cuenta, escribe su código
              y guárdala de nuevo.
            </p>
            <FormularioCuentaContable />
            <TablaDatos
              id="plan"
              titulo="Plan de cuentas"
              archivo="sefting-plan-de-cuentas"
              columnas={[
                { id: "codigo", titulo: "Código", ancho: 12 },
                { id: "nombre", titulo: "Nombre", ancho: 60 },
                { id: "estado", titulo: "Estado", tipo: "opcion" },
              ]}
              filas={cuentas.map((c) => ({
                codigo: c.codigo,
                nombre: c.nombre,
                estado: c.activa ? "Activa" : "Inactiva",
              }))}
            />
          </section>
          <section className="erp-panel erp-card mb-5">
            <h2>Cuenta de cada operación</h2>
            <p className="erp-muted text-sm">
              Las usan los asientos automáticos.
            </p>
            {ops.data.map((x) => (
              <FilaEditable
                key={x.clave}
                etiqueta="Cambiar"
                datos={
                  <>
                    {x.descripcion}{" "}
                    <span className="erp-muted">
                      · {x.cuenta} {nombre(x.cuenta)}
                    </span>
                  </>
                }
              >
                <FormularioCuentaOperacion {...x} cuentas={activas} />
              </FilaEditable>
            ))}
          </section>
          <section className="erp-panel erp-card">
            <h2>Reglas de clasificación</h2>
            <p className="erp-muted text-sm">
              Si el concepto de un gasto o ingreso contiene la palabra, va a la
              cuenta indicada. Una clasificación hecha a mano tiene prioridad.
            </p>
            <FormularioRegla cuentas={activas} />
            {rs.data.map((x) => (
              <FilaEditable
                key={x.id}
                datos={
                  <>
                    «{x.patron}»{" "}
                    <span className="erp-muted">
                      · {x.naturaleza} · {x.cuenta} {nombre(x.cuenta)}
                      {!x.activa && " · inactiva"}
                    </span>
                  </>
                }
              >
                <FormularioRegla cuentas={activas} regla={x} />
              </FilaEditable>
            ))}
          </section>
        </>
      )}
    </>
  );
}
