import Link from "next/link";
import { z } from "zod";
import { Desplegable, FilaEditable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { anioActualLima } from "@/lib/sistema/dashboard";
import {
  filaObligacion,
  leerObligaciones,
  reportesDisponibles,
} from "@/lib/sistema/obligaciones-regimen";
import { nombreRegimen } from "@/lib/sistema/regimen";
import { sol } from "@/lib/sistema/taller";
import {
  FormularioConfirmarObligacion,
  FormularioObligacion,
  FormularioRetirarObligacion,
} from "./formularios";

const numero = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 2 });

export default async function ObligacionesRegimen() {
  const { client } = await requireAccess(true);
  const anio = anioActualLima();
  const [empresa, filas] = await Promise.all([
    client.rpc("obligaciones_empresa_erp", { p_anio: anio }),
    client
      .from("obligaciones_regimen")
      .select(
        "id,regimen,desde_ingresos,hasta_ingresos,unidad,obligacion,enlace_reporte,fuente,confirmado_contador,confirmado,retirado,motivo_retiro",
      )
      .is("retirado", null)
      .order("regimen")
      .order("obligacion")
      .limit(300),
  ]);
  const datos = empresa.error ? null : leerObligaciones(empresa.data);
  const lista = z.array(filaObligacion).safeParse(filas.data);
  const rango = (f: z.infer<typeof filaObligacion>) => {
    const u = f.unidad === "uit" ? " UIT" : "";
    const desde =
      f.unidad === "uit"
        ? numero.format(f.desde_ingresos)
        : sol.format(f.desde_ingresos);
    if (f.hasta_ingresos === null) return `desde ${desde}${u}`;
    const hasta =
      f.unidad === "uit"
        ? numero.format(f.hasta_ingresos)
        : sol.format(f.hasta_ingresos);
    return `de ${desde} a menos de ${hasta}${u}`;
  };

  return (
    <>
      <Link className="underline" href="/sistema/regimen">
        Volver a Régimen tributario
      </Link>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">SISTEMA</p>
          <h1>Obligaciones del régimen</h1>
          <p className="erp-muted">
            Qué registros y libros corresponden a la empresa según su régimen y
            sus ingresos del año. Las carga administración y se muestran solo
            cuando el contador las confirma.
          </p>
        </div>
      </header>

      <section className="erp-panel erp-card">
        <h2>
          Lo que corresponde en {anio} · {nombreRegimen(datos?.regimen)}
        </h2>
        {!datos ? (
          <p className="erp-notice" role="alert">
            No se pudieron consultar las obligaciones. Revisa en Diagnóstico que
            las migraciones estén aplicadas.
          </p>
        ) : (
          <>
            <p className="erp-muted text-sm">
              Ingresos del año sin IGV: {sol.format(datos.ingresos)}
              {datos.pendientes_confirmar > 0 &&
                ` · ${datos.pendientes_confirmar} obligación(es) por confirmar`}
              {datos.falta_uit &&
                " · Falta confirmar la UIT del año: las obligaciones en UIT no se evalúan"}
            </p>
            {!datos.regimen ? (
              <p>
                Registra el régimen de la empresa en{" "}
                <Link className="underline" href="/sistema/regimen">
                  Régimen tributario
                </Link>
                .
              </p>
            ) : datos.obligaciones.length === 0 ? (
              <p>
                No hay obligaciones confirmadas para este régimen y estos
                ingresos.
              </p>
            ) : (
              <ul className="space-y-2">
                {datos.obligaciones.map((o) => (
                  <li key={o.id}>
                    <strong>{o.obligacion}</strong> ·{" "}
                    {o.enlace ? (
                      <Link className="underline" href={o.enlace}>
                        {reportesDisponibles[o.enlace] ?? "Abrir exportación"}
                      </Link>
                    ) : (
                      "La lleva el contador"
                    )}
                    <span className="erp-muted text-sm">
                      {" "}
                      · Confirmada por {o.contador} · {o.fuente}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className="erp-panel erp-card">
        <h2>Tabla de obligaciones</h2>
        {!lista.success ? (
          <p role="alert">No se pudo cargar la tabla.</p>
        ) : lista.data.length === 0 ? (
          <p>Aún no hay obligaciones cargadas.</p>
        ) : (
          <div className="erp-filas">
            {lista.data.map((f) => (
              <FilaEditable
                key={f.id}
                etiqueta="Confirmar, corregir o retirar"
                etiquetaAbierta="Cerrar"
                datos={
                  <>
                    <strong>
                      {nombreRegimen(f.regimen)} · {f.obligacion}
                    </strong>{" "}
                    <span
                      className="erp-status"
                      data-active={f.confirmado ? "true" : undefined}
                    >
                      {f.confirmado
                        ? `Confirmada por ${f.confirmado_contador}`
                        : "Pendiente del contador"}
                    </span>
                    <br />
                    <span className="erp-muted text-sm">
                      Ingresos {rango(f)} ·{" "}
                      {f.enlace_reporte
                        ? (reportesDisponibles[f.enlace_reporte] ??
                          f.enlace_reporte)
                        : "La lleva el contador"}{" "}
                      · {f.fuente}
                    </span>
                  </>
                }
              >
                {!f.confirmado && <FormularioConfirmarObligacion id={f.id} />}
                <Desplegable etiqueta="Corregir" etiquetaAbierta="Cancelar">
                  <FormularioObligacion
                    actual={{
                      id: f.id,
                      regimen: f.regimen,
                      desde: String(f.desde_ingresos),
                      hasta:
                        f.hasta_ingresos === null
                          ? ""
                          : String(f.hasta_ingresos),
                      unidad: f.unidad,
                      obligacion: f.obligacion,
                      enlace: f.enlace_reporte ?? "",
                      fuente: f.fuente,
                    }}
                  />
                </Desplegable>
                <FormularioRetirarObligacion id={f.id} />
              </FilaEditable>
            ))}
          </div>
        )}
        <Desplegable
          panel
          etiqueta="Agregar obligación"
          etiquetaAbierta="Cancelar"
        >
          <FormularioObligacion />
        </Desplegable>
      </section>
    </>
  );
}
