import { TablaDatos } from "@/components/sistema/tabla-datos";
import { requireAccess } from "@/lib/sistema/auth";
import {
  columnasMayor,
  libroMayor,
  numeroAsiento,
  origenes,
  rutaOrigen,
} from "@/lib/sistema/contabilidad";
import { sol } from "@/lib/sistema/taller";
import { leerCuentas, leerPeriodo, type Parametros } from "../datos";
import { EncabezadoContable, ErrorContable, FormularioPeriodo } from "../nav";

export default async function Mayor({
  searchParams,
}: {
  searchParams: Parametros;
}) {
  const { client } = await requireAccess(true);
  const { periodo, desde, actual, cuenta } = await leerPeriodo(searchParams);
  const cuentas = await leerCuentas(client);
  const elegida =
    cuentas.find((c) => c.codigo === cuenta)?.codigo ?? cuentas[0]?.codigo;
  const { data } = await client.rpc("libro_mayor_erp", {
    p_cuenta: elegida ?? "",
    p_desde: desde,
    p_hasta: periodo,
  });
  const m = libroMayor.safeParse(data);
  return (
    <>
      <EncabezadoContable
        seccion="mayor"
        titulo="Libro mayor"
        descripcion="Movimientos de una cuenta con su saldo corrido. Un saldo negativo es acreedor."
        periodo={periodo}
      >
        <FormularioPeriodo periodo={periodo} desde={desde} actual={actual}>
          <label>
            Cuenta{" "}
            <select name="cuenta" defaultValue={elegida}>
              {cuentas.map((c) => (
                <option key={c.codigo} value={c.codigo}>
                  {c.codigo} · {c.nombre}
                </option>
              ))}
            </select>
          </label>
        </FormularioPeriodo>
      </EncabezadoContable>
      {!m.success ? (
        <ErrorContable />
      ) : (
        <section className="erp-panel erp-card">
          <h2>
            {m.data.cuenta} · {m.data.nombre}
          </h2>
          <p className="erp-muted">
            Saldo inicial {sol.format(m.data.inicial)} · saldo final{" "}
            {sol.format(m.data.filas.at(-1)?.saldo ?? m.data.inicial)}
          </p>
          <TablaDatos
            id="mayor"
            titulo={`Mayor ${m.data.cuenta}`}
            columnas={columnasMayor}
            filas={m.data.filas.map((f) => ({
              asiento: numeroAsiento(f.periodo, f.asiento),
              fecha: f.fecha,
              origen: origenes[f.origen] ?? f.origen,
              documento: f.documento,
              glosa: f.glosa,
              tercero: f.tercero,
              debe: f.debe || null,
              haber: f.haber || null,
              saldo: f.saldo,
              ruta: rutaOrigen(f.origen, f.origen_id),
            }))}
            archivo={`sefting-mayor-${m.data.cuenta}-${desde}-${periodo}`}
            vacio="La cuenta no tuvo movimientos en este periodo."
          />
        </section>
      )}
    </>
  );
}
