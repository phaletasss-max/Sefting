import Link from "next/link";
import { z } from "zod";
import type { requireAccess } from "@/lib/sistema/auth";
import { sol } from "@/lib/sistema/taller";
import { FormularioRegimen } from "./regimen-form";
import { regimenes } from "./regimenes";

const n = z.coerce.number();
const resumen = z.object({
  vista: z.enum(["demo", "ruc"]),
  regimen_tributario: z.enum(["NRUS", "RER", "RMT", "GENERAL"]).nullable(),
  ruc: z.string().nullable(),
  ventas_anio: n,
  ventas_cantidad_anio: n,
  ventas_totales_anio: n,
  ventas_fiscales_anio: n,
  ventas_hoy: n,
  compras_anio: n,
  compras_cantidad_anio: n,
  cxp_pendiente: n,
  productos_activos: n,
  servicios_activos: n,
  caja_efectivo: n,
  caja_turnos_abiertos: n,
  cobros_hoy: z.record(z.string(), n),
  cpe: z.record(z.string(), z.object({ cantidad: n, importe: n })),
  doce_meses: z.array(
    z.object({ mes: z.string(), ventas: n, compras: n, diferencia: n }),
  ),
  top_productos: z.array(
    z.object({ nombre: z.string(), tipo: z.string(), cantidad: n, base: n }),
  ),
});
type Resumen = z.infer<typeof resumen>;

const mesCorto = new Intl.DateTimeFormat("es-PE", {
  month: "short",
  timeZone: "UTC",
});
const mesLargo = new Intl.DateTimeFormat("es-PE", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const porcentaje = new Intl.NumberFormat("es-PE", {
  style: "percent",
  maximumFractionDigits: 1,
});
const entero = new Intl.NumberFormat("es-PE");
const fechaMes = (mes: string) => new Date(`${mes}-01T00:00:00Z`);

const estadosCpe = [
  ["aceptado", "Aceptados"],
  ["pendiente", "Pendientes"],
  ["enviando", "Enviando"],
  ["incierto", "Por confirmar"],
  ["rechazado", "Rechazados"],
  ["preparado", "Preparados"],
] as const;

const medios: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  billetera: "Billetera digital",
};

export async function ResumenErp({
  client,
  vista,
  admin,
}: {
  client: Awaited<ReturnType<typeof requireAccess>>["client"];
  vista: "demo" | "ruc";
  admin: boolean;
}) {
  const { data, error } = await client.rpc("dashboard_erp", { p_vista: vista });
  const datos = resumen.safeParse(data);
  return (
    <section className="erp-resumen" aria-labelledby="resumen-titulo">
      <header className="erp-section-header">
        <div>
          <h2 id="resumen-titulo">Vista general</h2>
          <p className="erp-muted">
            {vista === "demo"
              ? "Sefting Demo: todas las ventas vigentes, internas y con comprobante."
              : "Sefting RUC: solo ventas con comprobante aceptado por SUNAT."}
          </p>
        </div>
        <nav className="erp-segmentado" aria-label="Vista del dashboard">
          <Link
            href="/sistema?vista=demo"
            aria-current={vista === "demo" ? "page" : undefined}
          >
            Demo · todo
          </Link>
          <Link
            href="/sistema?vista=ruc"
            aria-current={vista === "ruc" ? "page" : undefined}
          >
            RUC · SUNAT
          </Link>
        </nav>
      </header>
      {error || !datos.success ? (
        <p className="erp-notice" role="alert">
          No se pudo cargar la vista general. Revisa en Diagnóstico que las
          migraciones estén aplicadas.
        </p>
      ) : (
        <Contenido datos={datos.data} admin={admin} />
      )}
    </section>
  );
}

function Contenido({ datos, admin }: { datos: Resumen; admin: boolean }) {
  const diferenciaAnio = datos.ventas_anio - datos.compras_anio;
  const aceptados = datos.cpe.aceptado?.cantidad ?? 0;
  const pendientesCpe = ["pendiente", "enviando", "incierto"].reduce(
    (suma, estado) => suma + (datos.cpe[estado]?.cantidad ?? 0),
    0,
  );
  const cobrosHoy = Object.values(datos.cobros_hoy).reduce((a, b) => a + b, 0);
  const tarjetas: [string, string, string][] = [
    [
      "Ventas del año",
      sol.format(datos.ventas_anio),
      `${entero.format(datos.ventas_cantidad_anio)} ventas · hoy ${sol.format(datos.ventas_hoy)}`,
    ],
    [
      "Compras del año",
      sol.format(datos.compras_anio),
      `${entero.format(datos.compras_cantidad_anio)} órdenes recibidas`,
    ],
    [
      "Diferencia del año",
      sol.format(diferenciaAnio),
      "Ventas menos compras recibidas",
    ],
    [
      "Efectivo en caja",
      sol.format(datos.caja_efectivo),
      datos.caja_turnos_abiertos
        ? `${datos.caja_turnos_abiertos} turno(s) abierto(s) · cobros de hoy ${sol.format(cobrosHoy)}`
        : `Sin turnos abiertos · cobros de hoy ${sol.format(cobrosHoy)}`,
    ],
    [
      "Enviados a SUNAT",
      entero.format(aceptados),
      pendientesCpe
        ? `Aceptados este año · ${pendientesCpe} en trámite`
        : "Comprobantes aceptados este año",
    ],
    [
      "Por pagar a proveedores",
      sol.format(datos.cxp_pendiente),
      "Saldo de compras recibidas",
    ],
    [
      "Catálogo",
      entero.format(datos.productos_activos),
      `Productos activos · ${entero.format(datos.servicios_activos)} servicios`,
    ],
  ];
  if (datos.vista === "demo")
    tarjetas.splice(1, 0, [
      "Facturado o boleteado",
      datos.ventas_totales_anio
        ? porcentaje.format(
            datos.ventas_fiscales_anio / datos.ventas_totales_anio,
          )
        : "—",
      `${sol.format(datos.ventas_fiscales_anio)} de ${sol.format(datos.ventas_totales_anio)} brutos`,
    ]);

  return (
    <>
      <dl className="erp-kpis">
        {tarjetas.map(([titulo, valor, detalle]) => (
          <div className="erp-panel erp-kpi" key={titulo}>
            <dt>{titulo}</dt>
            <dd className="erp-kpi-valor">{valor}</dd>
            <dd className="erp-muted text-sm">{detalle}</dd>
          </div>
        ))}
        <div className="erp-panel erp-kpi">
          <dt>Régimen tributario</dt>
          <dd className="erp-kpi-valor erp-kpi-texto">
            {datos.regimen_tributario
              ? regimenes[datos.regimen_tributario]
              : "Sin definir"}
          </dd>
          <dd className="erp-muted text-sm">
            {datos.ruc ? `RUC ${datos.ruc}` : "Registra el RUC de la empresa"}
          </dd>
        </div>
      </dl>
      {admin && (
        <details className="erp-panel erp-card">
          <summary>Configurar régimen tributario</summary>
          <FormularioRegimen actual={datos.regimen_tributario} />
        </details>
      )}
      <Grafico12Meses meses={datos.doce_meses} vista={datos.vista} />
      <div className="erp-grid">
        <section className="erp-panel erp-card">
          <h3>Más vendidos del año</h3>
          {datos.top_productos.length ? (
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Producto o servicio</th>
                    <th scope="col">Cantidad</th>
                    <th scope="col">Base sin IGV</th>
                  </tr>
                </thead>
                <tbody>
                  {datos.top_productos.map((item) => (
                    <tr key={`${item.tipo}-${item.nombre}`}>
                      <th scope="row">
                        {item.nombre}
                        <span className="erp-muted text-sm">
                          {" "}
                          · {item.tipo === "servicio" ? "Servicio" : "Repuesto"}
                        </span>
                      </th>
                      <td>{entero.format(item.cantidad)}</td>
                      <td>{sol.format(item.base)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Sin ventas registradas este año.</p>
          )}
        </section>
        <section className="erp-panel erp-card">
          <h3>Comprobantes SUNAT del año</h3>
          <ul className="space-y-2">
            {estadosCpe.map(([estado, etiqueta]) => (
              <li key={estado} className="flex justify-between gap-3">
                <span>{etiqueta}</span>
                <span className="font-semibold">
                  {entero.format(datos.cpe[estado]?.cantidad ?? 0)} ·{" "}
                  {sol.format(datos.cpe[estado]?.importe ?? 0)}
                </span>
              </li>
            ))}
          </ul>
          <h3 className="mt-4">Cobros de hoy por medio</h3>
          {Object.keys(datos.cobros_hoy).length ? (
            <ul className="space-y-2">
              {Object.entries(datos.cobros_hoy).map(([medio, importe]) => (
                <li key={medio} className="flex justify-between gap-3">
                  <span>{medios[medio] ?? medio}</span>
                  <span className="font-semibold">{sol.format(importe)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="erp-muted">Aún no hay cobros hoy.</p>
          )}
        </section>
      </div>
    </>
  );
}

function Grafico12Meses({
  meses,
  vista,
}: {
  meses: Resumen["doce_meses"];
  vista: "demo" | "ruc";
}) {
  const ancho = 720;
  const alto = 240;
  const margen = { arriba: 12, derecha: 8, abajo: 28, izquierda: 64 };
  const areaAncho = ancho - margen.izquierda - margen.derecha;
  const areaAlto = alto - margen.arriba - margen.abajo;
  const maximo = Math.max(
    1,
    ...meses.flatMap((m) => [Math.max(m.ventas, 0), m.compras]),
  );
  const paso = Math.pow(10, Math.floor(Math.log10(maximo)));
  const tope = Math.ceil(maximo / paso) * paso;
  const marcas = [0, 0.25, 0.5, 0.75, 1].map((f) => f * tope);
  const grupo = areaAncho / Math.max(meses.length, 1);
  const barra = Math.min(18, (grupo - 10) / 2);
  const y = (valor: number) =>
    margen.arriba + areaAlto - (Math.max(valor, 0) / tope) * areaAlto;
  const compacto = {
    format: (valor: number) =>
      valor >= 1000
        ? `${entero.format(valor / 1000)} mil`
        : entero.format(valor),
  };
  const columna = (x: number, valor: number) => {
    const base = margen.arriba + areaAlto;
    const h = base - y(valor);
    if (h <= 0) return "";
    const r = Math.min(4, h, barra / 2);
    return `M${x},${base}V${base - h + r}Q${x},${base - h} ${x + r},${base - h}H${x + barra - r}Q${x + barra},${base - h} ${x + barra},${base - h + r}V${base}Z`;
  };
  const totalVentas = meses.reduce((s, m) => s + m.ventas, 0);
  const totalCompras = meses.reduce((s, m) => s + m.compras, 0);

  return (
    <section className="erp-panel erp-card erp-viz">
      <h3>Ventas y compras · últimos 12 meses</h3>
      <p className="erp-muted text-sm">
        Ventas {sol.format(totalVentas)} · Compras {sol.format(totalCompras)} ·
        Diferencia {sol.format(totalVentas - totalCompras)}
        {vista === "ruc" && " · solo ventas aceptadas por SUNAT"}
      </p>
      <ul className="erp-leyenda" aria-hidden="true">
        <li>
          <span className="erp-muestra erp-serie-ventas" /> Ventas
        </li>
        <li>
          <span className="erp-muestra erp-serie-compras" /> Compras
        </li>
      </ul>
      <svg
        viewBox={`0 0 ${ancho} ${alto}`}
        role="img"
        aria-label="Gráfico de barras de ventas y compras por mes. Los datos completos están en la tabla siguiente."
        className="erp-grafico"
      >
        {marcas.map((valor) => (
          <g key={valor}>
            <line
              x1={margen.izquierda}
              x2={ancho - margen.derecha}
              y1={y(valor)}
              y2={y(valor)}
              className="erp-grid-linea"
            />
            <text
              x={margen.izquierda - 8}
              y={y(valor)}
              className="erp-eje"
              textAnchor="end"
              dominantBaseline="middle"
            >
              {compacto.format(valor)}
            </text>
          </g>
        ))}
        {meses.map((m, i) => {
          const x0 = margen.izquierda + i * grupo + (grupo - barra * 2 - 2) / 2;
          return (
            <g key={m.mes} className="erp-grupo">
              <title>
                {`${mesLargo.format(fechaMes(m.mes))}: ventas ${sol.format(m.ventas)}, compras ${sol.format(m.compras)}, diferencia ${sol.format(m.diferencia)}`}
              </title>
              <rect
                x={margen.izquierda + i * grupo}
                y={margen.arriba}
                width={grupo}
                height={areaAlto}
                className="erp-hit"
              />
              <path d={columna(x0, m.ventas)} className="erp-serie-ventas" />
              <path
                d={columna(x0 + barra + 2, m.compras)}
                className="erp-serie-compras"
              />
              <text
                x={margen.izquierda + i * grupo + grupo / 2}
                y={alto - 8}
                className="erp-eje"
                textAnchor="middle"
              >
                {mesCorto.format(fechaMes(m.mes)).replace(".", "")}
              </text>
            </g>
          );
        })}
      </svg>
      <details>
        <summary>Ver tabla de datos</summary>
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th scope="col">Mes</th>
                <th scope="col">Ventas</th>
                <th scope="col">Compras</th>
                <th scope="col">Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {meses.map((m) => (
                <tr key={m.mes}>
                  <th scope="row">{mesLargo.format(fechaMes(m.mes))}</th>
                  <td>{sol.format(m.ventas)}</td>
                  <td>{sol.format(m.compras)}</td>
                  <td>{sol.format(m.diferencia)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
