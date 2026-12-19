import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Boxes,
  Download,
  FileCheck2,
  HandCoins,
  Percent,
  ReceiptText,
  ShoppingCart,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Desplegable } from "@/components/sistema/desplegable";
import type { requireAccess } from "@/lib/sistema/auth";
import {
  estadosCpeDashboard,
  regimenesTributarios,
  resumenDashboard,
  variacion,
  type ResumenDashboard,
} from "@/lib/sistema/dashboard";
import { sol } from "@/lib/sistema/taller";
import { FormularioRegimen } from "./regimen-form";
import { TopesRegimen } from "./topes-regimen";

type Vista = "demo" | "ruc";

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
const cambio = new Intl.NumberFormat("es-PE", {
  style: "percent",
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});
const entero = new Intl.NumberFormat("es-PE");
const fechaMes = (mes: string) => new Date(`${mes}-01T00:00:00Z`);
const corto = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1 });
const compacto = (valor: number) =>
  Math.abs(valor) >= 1000
    ? `${corto.format(valor / 1000)} mil`
    : entero.format(Math.round(valor));

const medios: Record<string, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  billetera: "Billetera digital",
  yape: "Yape",
  plin: "Plin",
};

/** Enlace al dashboard con la vista y el año; el año en curso no se escribe en la URL. */
function enlace(vista: Vista, anio: number, actual: number) {
  const consulta = new URLSearchParams();
  if (vista === "ruc") consulta.set("vista", "ruc");
  if (anio !== actual) consulta.set("anio", String(anio));
  const texto = consulta.toString();
  return texto ? `/sistema?${texto}` : "/sistema";
}

export async function ResumenErp({
  client,
  vista,
  anio,
  admin,
  mesCotizacion,
  vendedorCotizacion,
}: {
  client: Awaited<ReturnType<typeof requireAccess>>["client"];
  vista: Vista;
  anio: number;
  admin: boolean;
  mesCotizacion?: string;
  vendedorCotizacion?: string;
}) {
  const { data, error } = await client.rpc("dashboard_erp", {
    p_vista: vista,
    p_anio: anio,
  });
  const resultado = resumenDashboard.safeParse(data);
  const datos = !error && resultado.success ? resultado.data : null;
  const actual = datos?.anios[0] ?? anio;
  const anios = datos?.anios ?? [anio];

  return (
    <section className="erp-resumen" aria-labelledby="resumen-titulo">
      <header className="erp-section-header">
        <div>
          <h2 id="resumen-titulo">
            Vista general · {anio}
            {datos?.anio_en_curso && " hasta hoy"}
          </h2>
          <p className="erp-muted">
            {vista === "demo"
              ? "General: todas las ventas vigentes, netas, por fecha original; no es un registro fiscal histórico."
              : "Declaración: solo ventas con comprobante emitido en SUNAT."}
          </p>
        </div>
        <div className="erp-resumen-controles">
          <nav className="erp-segmentado" aria-label="Vista del dashboard">
            {(
              [
                ["demo", "General"],
                ["ruc", "Declaración"],
              ] as const
            ).map(([valor, etiqueta]) => (
              <Link
                key={valor}
                href={enlace(valor, anio, actual)}
                aria-current={vista === valor ? "page" : undefined}
              >
                {etiqueta}
              </Link>
            ))}
          </nav>
          {anios.length > 1 && (
            <nav className="erp-segmentado" aria-label="Año del dashboard">
              {anios.map((valor) => (
                <Link
                  key={valor}
                  href={enlace(vista, valor, actual)}
                  aria-current={valor === anio ? "page" : undefined}
                >
                  {valor}
                </Link>
              ))}
            </nav>
          )}
          {datos && (
            <a
              className="btn btn-outline"
              href={
                "/sistema/dashboard/exportar?" +
                new URLSearchParams({
                  vista,
                  anio: String(anio),
                  mesCotizacion: mesCotizacion ?? "",
                  vendedorCotizacion: vendedorCotizacion ?? "",
                })
              }
              download
            >
              <Download size={16} aria-hidden="true" />
              Exportar a Excel
            </a>
          )}
        </div>
      </header>
      {datos?.anio_en_curso && (
        <TopesRegimen client={client} vista={vista} admin={admin} />
      )}
      {datos ? (
        <Contenido datos={datos} admin={admin} />
      ) : (
        <p className="erp-notice" role="alert">
          No se pudo cargar la vista general. Revisa en Diagnóstico que las
          migraciones estén aplicadas.
        </p>
      )}
    </section>
  );
}

/** Texto de la comparación con el periodo anterior: flecha, porcentaje y monto previo. */
function Comparacion({
  actual,
  anterior,
  periodo,
  crecerEsBueno = false,
}: {
  actual: number;
  anterior: number;
  periodo: string;
  crecerEsBueno?: boolean;
}) {
  const valor = variacion(actual, anterior);
  if (valor === null) return <>Sin datos para comparar con {periodo}</>;
  const flecha = valor > 0 ? "▲" : valor < 0 ? "▼" : "＝";
  return (
    <>
      <span
        className="erp-delta"
        data-signo={crecerEsBueno && valor > 0 ? "sube" : undefined}
      >
        <span aria-hidden="true">{flecha}</span> {cambio.format(valor)}
      </span>{" "}
      frente a {periodo} ({sol.format(anterior)})
    </>
  );
}

function Contenido({
  datos,
  admin,
}: {
  datos: ResumenDashboard;
  admin: boolean;
}) {
  const enCurso = datos.anio_en_curso;
  const nombreAnio = enCurso ? "del año" : `de ${datos.anio}`;
  const periodoAnterior = enCurso
    ? `el mismo periodo de ${datos.anio - 1}`
    : String(datos.anio - 1);
  const diferenciaAnio = datos.ventas_anio - datos.compras_anio;
  const diferenciaAnterior =
    datos.ventas_anio_anterior - datos.compras_anio_anterior;
  const aceptados = datos.cpe.aceptado?.cantidad ?? 0;
  const pendientesCpe = ["pendiente", "enviando", "incierto"].reduce(
    (suma, estado) => suma + (datos.cpe[estado]?.cantidad ?? 0),
    0,
  );
  const cobrosHoy = Object.values(datos.cobros_hoy).reduce((a, b) => a + b, 0);
  const reembolsosHoy = datos.reembolsos_parciales_hoy ?? 0;
  const tarjetas: {
    titulo: string;
    valor: string;
    detalle: ReactNode;
    icono: LucideIcon;
    principal?: boolean;
  }[] = [
    {
      titulo: `Ventas ${nombreAnio}`,
      icono: ReceiptText,
      principal: true,
      valor: sol.format(datos.ventas_anio),
      detalle: (
        <>
          {entero.format(datos.ventas_cantidad_anio)} ventas
          {enCurso && ` · hoy ${sol.format(datos.ventas_hoy)}`}
          <br />
          <Comparacion
            actual={datos.ventas_anio}
            anterior={datos.ventas_anio_anterior}
            crecerEsBueno
            periodo={periodoAnterior}
          />
        </>
      ),
    },
    {
      titulo: `Compras ${nombreAnio}`,
      icono: ShoppingCart,
      principal: true,
      valor: sol.format(datos.compras_anio),
      detalle: (
        <>
          {entero.format(datos.compras_cantidad_anio)} órdenes recibidas
          <br />
          <Comparacion
            actual={datos.compras_anio}
            anterior={datos.compras_anio_anterior}
            periodo={periodoAnterior}
          />
        </>
      ),
    },
    {
      titulo: `Diferencia ${nombreAnio}`,
      icono: ArrowLeftRight,
      principal: true,
      valor: sol.format(diferenciaAnio),
      detalle: (
        <>
          Ventas menos compras recibidas
          <br />
          {periodoAnterior.charAt(0).toUpperCase() +
            periodoAnterior.slice(1)}: {sol.format(diferenciaAnterior)}
        </>
      ),
    },
    {
      titulo: "Efectivo en caja hoy",
      icono: Wallet,
      principal: true,
      valor: sol.format(datos.caja_efectivo),
      detalle: datos.caja_turnos_abiertos
        ? `${datos.caja_turnos_abiertos} turno(s) abierto(s) · cobros de hoy ${sol.format(cobrosHoy)}`
        : `Sin turnos abiertos · cobros de hoy ${sol.format(cobrosHoy)}`,
    },
    {
      titulo: "Enviados a SUNAT",
      icono: FileCheck2,
      valor: entero.format(aceptados),
      detalle: pendientesCpe
        ? `Aceptados en ${datos.anio} · ${pendientesCpe} en trámite`
        : `Comprobantes aceptados en ${datos.anio}`,
    },
    {
      titulo: "Cuentas por pagar",
      icono: HandCoins,
      valor: sol.format(datos.cxp_pendiente),
      detalle:
        datos.cxp_manual === undefined
          ? "Saldo de compras recibidas a la fecha (esquema anterior)"
          : "Compras " +
            sol.format(datos.cxp_compras ?? 0) +
            " · Manuales " +
            sol.format(datos.cxp_manual) +
            " · A favor " +
            sol.format(datos.cxp_saldo_favor ?? 0) +
            " (sin compensar)",
    },
    {
      titulo: "Catálogo",
      icono: Boxes,
      valor: entero.format(datos.productos_activos),
      detalle: `Productos activos · ${entero.format(datos.servicios_activos)} servicios`,
    },
  ];
  if (datos.vista === "demo")
    tarjetas.push({
      titulo: "Facturado o boleteado",
      icono: Percent,
      valor: datos.ventas_totales_anio
        ? porcentaje.format(
            datos.ventas_fiscales_anio / datos.ventas_totales_anio,
          )
        : "—",
      detalle: `${sol.format(datos.ventas_fiscales_anio)} de ${sol.format(datos.ventas_totales_anio)} brutos`,
    });
  const tarjeta = ({
    titulo,
    valor,
    detalle,
    icono: Icono,
  }: (typeof tarjetas)[number]) => (
    <div className="erp-panel erp-kpi" key={titulo}>
      <dt>
        {titulo}
        <Icono size={16} aria-hidden="true" />
      </dt>
      <dd className="erp-kpi-valor">{valor}</dd>
      <dd className="erp-muted text-sm">{detalle}</dd>
    </div>
  );

  return (
    <>
      <dl className="erp-kpis erp-kpis-principales">
        {tarjetas.filter((t) => t.principal).map(tarjeta)}
      </dl>
      <dl className="erp-kpis">
        {tarjetas.filter((t) => !t.principal).map(tarjeta)}
        <div className="erp-panel erp-kpi">
          <dt>Régimen tributario</dt>
          <dd className="erp-kpi-valor erp-kpi-texto">
            {datos.regimen_tributario
              ? regimenesTributarios[datos.regimen_tributario]
              : "Sin definir"}
          </dd>
          <dd className="erp-muted text-sm">
            {datos.ruc ? `RUC ${datos.ruc}` : "Registra el RUC de la empresa"}
          </dd>
          {admin && (
            <dd>
              <Desplegable
                etiqueta={
                  datos.regimen_tributario
                    ? "Cambiar régimen"
                    : "Definir régimen"
                }
                className="erp-desplegable-compacto"
              >
                <FormularioRegimen actual={datos.regimen_tributario} />
              </Desplegable>
            </dd>
          )}
        </div>
      </dl>
      <div className="erp-grid erp-grid-graficos">
        <GraficoVentasCompras datos={datos} />
        <GraficoDiferencia datos={datos} />
      </div>
      <div className="erp-grid">
        <MasVendidos datos={datos} />
        <section className="erp-panel erp-card">
          <h3>Comprobantes SUNAT de {datos.anio}</h3>
          <ul className="erp-lista-datos">
            {estadosCpeDashboard.map(([estado, etiqueta]) => (
              <li key={estado}>
                <span>{etiqueta}</span>
                <span className="font-semibold">
                  {entero.format(datos.cpe[estado]?.cantidad ?? 0)} ·{" "}
                  {sol.format(datos.cpe[estado]?.importe ?? 0)}
                </span>
              </li>
            ))}
          </ul>
          <h3 className="mt-4">Cobros de hoy por medio</h3>
          <p>
            Reembolsos parciales en efectivo hoy: {sol.format(reembolsosHoy)}{" "}
            (separados de los cobros brutos).
          </p>
          {datos.cxc_pendiente !== undefined && (
            <p>
              Cuentas por cobrar vigentes: {sol.format(datos.cxc_pendiente)}
            </p>
          )}
          {Object.keys(datos.cobros_hoy).length ? (
            <ul className="erp-lista-datos">
              {Object.entries(datos.cobros_hoy).map(([medio, importe]) => (
                <li key={medio}>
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

/** Dimensiones comunes de los gráficos mensuales. */
const lienzo = {
  ancho: 560,
  alto: 240,
  arriba: 12,
  derecha: 8,
  abajo: 28,
  izquierda: 60,
};
const areaAncho = lienzo.ancho - lienzo.izquierda - lienzo.derecha;
const areaAlto = lienzo.alto - lienzo.arriba - lienzo.abajo;

/** Tope «redondo» del eje para que las marcas caigan en números legibles. */
function topeEje(maximo: number) {
  const valor = Math.max(1, maximo);
  const paso = Math.pow(10, Math.floor(Math.log10(valor)));
  return Math.ceil(valor / paso) * paso;
}

/** Columna con las esquinas del extremo de datos redondeadas (hacia arriba o hacia abajo). */
function columna(x: number, base: number, alto: number, ancho: number) {
  if (Math.abs(alto) < 0.5) return "";
  const r = Math.min(4, Math.abs(alto), ancho / 2);
  const s = alto > 0 ? -1 : 1;
  const punta = base + s * Math.abs(alto);
  return `M${x},${base}V${punta - s * r}Q${x},${punta} ${x + r},${punta}H${x + ancho - r}Q${x + ancho},${punta} ${x + ancho},${punta - s * r}V${base}Z`;
}

function EjeMeses({ meses }: { meses: ResumenDashboard["doce_meses"] }) {
  const grupo = areaAncho / Math.max(meses.length, 1);
  return meses.map((m, i) => (
    <text
      key={m.mes}
      x={lienzo.izquierda + i * grupo + grupo / 2}
      y={lienzo.alto - 8}
      className="erp-eje"
      textAnchor="middle"
    >
      {mesCorto.format(fechaMes(m.mes)).replace(".", "")}
    </text>
  ));
}

function TablaMeses({ meses }: { meses: ResumenDashboard["doce_meses"] }) {
  return (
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
  );
}

function GraficoVentasCompras({ datos }: { datos: ResumenDashboard }) {
  const meses = datos.doce_meses;
  const tope = topeEje(
    Math.max(...meses.flatMap((m) => [Math.max(m.ventas, 0), m.compras])),
  );
  const marcas = [0, 0.25, 0.5, 0.75, 1].map((f) => f * tope);
  const grupo = areaAncho / Math.max(meses.length, 1);
  const barra = Math.min(16, (grupo - 8) / 2);
  const base = lienzo.arriba + areaAlto;
  const alto = (valor: number) => (Math.max(valor, 0) / tope) * areaAlto;
  const y = (valor: number) => base - alto(valor);
  const totalVentas = meses.reduce((s, m) => s + m.ventas, 0);
  const totalCompras = meses.reduce((s, m) => s + m.compras, 0);

  return (
    <section className="erp-panel erp-card erp-viz">
      <h3>
        Ventas y compras ·{" "}
        {datos.anio_en_curso
          ? "últimos 12 meses"
          : `enero a diciembre de ${datos.anio}`}
      </h3>
      <p className="erp-muted text-sm">
        Ventas {sol.format(totalVentas)} · Compras {sol.format(totalCompras)}
        {datos.vista === "ruc" && " · solo ventas aceptadas por SUNAT"}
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
        viewBox={`0 0 ${lienzo.ancho} ${lienzo.alto}`}
        role="img"
        aria-label="Gráfico de barras de ventas y compras por mes. Los datos completos están en la tabla siguiente."
        className="erp-grafico"
      >
        {marcas.map((valor) => (
          <g key={valor}>
            <line
              x1={lienzo.izquierda}
              x2={lienzo.ancho - lienzo.derecha}
              y1={y(valor)}
              y2={y(valor)}
              className="erp-grid-linea"
            />
            <text
              x={lienzo.izquierda - 8}
              y={y(valor)}
              className="erp-eje"
              textAnchor="end"
              dominantBaseline="middle"
            >
              {compacto(valor)}
            </text>
          </g>
        ))}
        {meses.map((m, i) => {
          const x0 = lienzo.izquierda + i * grupo + (grupo - barra * 2 - 2) / 2;
          return (
            <g key={m.mes} className="erp-grupo">
              <title>
                {`${mesLargo.format(fechaMes(m.mes))}: ventas ${sol.format(m.ventas)}, compras ${sol.format(m.compras)}`}
              </title>
              <rect
                x={lienzo.izquierda + i * grupo}
                y={lienzo.arriba}
                width={grupo}
                height={areaAlto}
                className="erp-hit"
              />
              <path
                d={columna(x0, base, alto(m.ventas), barra)}
                className="erp-serie-ventas"
              />
              <path
                d={columna(x0 + barra + 2, base, alto(m.compras), barra)}
                className="erp-serie-compras"
              />
            </g>
          );
        })}
        <EjeMeses meses={meses} />
      </svg>
      <TablaMeses meses={meses} />
    </section>
  );
}

/** Diferencia mensual (ventas − compras) en barras divergentes alrededor de cero. */
function GraficoDiferencia({ datos }: { datos: ResumenDashboard }) {
  const meses = datos.doce_meses;
  const mayor = Math.max(...meses.map((m) => m.diferencia), 0);
  const menor = Math.min(...meses.map((m) => m.diferencia), 0);
  // Escala común para ambos lados; el cero se ubica según la proporción de cada uno.
  const rango = topeEje(mayor - menor || 1);
  const arriba = mayor === 0 && menor === 0 ? 1 : mayor / (mayor - menor);
  const cero = lienzo.arriba + areaAlto * arriba;
  const escala = areaAlto / rango;
  const grupo = areaAncho / Math.max(meses.length, 1);
  const barra = Math.min(22, grupo - 10);
  const total = meses.reduce((s, m) => s + m.diferencia, 0);
  const positivos = meses.filter((m) => m.diferencia > 0).length;
  const negativos = meses.filter((m) => m.diferencia < 0).length;
  // Rótulos del eje: cero y los extremos que no se encimen con él.
  const marcas = [0, mayor, menor].filter(
    (valor, i) => i === 0 || Math.abs(valor * escala) >= 14,
  );

  return (
    <section className="erp-panel erp-card erp-viz">
      <h3>
        Diferencia mensual ·{" "}
        {datos.anio_en_curso ? "últimos 12 meses" : String(datos.anio)}
      </h3>
      <p className="erp-muted text-sm">
        Ventas menos compras: {sol.format(total)} en el periodo · {positivos}{" "}
        {positivos === 1 ? "mes" : "meses"} a favor, {negativos} en contra
      </p>
      <ul className="erp-leyenda" aria-hidden="true">
        <li>
          <span className="erp-muestra erp-diferencia-favor" /> Vendió más de lo
          que compró
        </li>
        <li>
          <span className="erp-muestra erp-diferencia-contra" /> Compró más de
          lo que vendió
        </li>
      </ul>
      <svg
        viewBox={`0 0 ${lienzo.ancho} ${lienzo.alto}`}
        role="img"
        aria-label="Gráfico de barras de la diferencia entre ventas y compras por mes. Los datos completos están en la tabla siguiente."
        className="erp-grafico"
      >
        {marcas.map((valor) => (
          <g key={valor}>
            <line
              x1={lienzo.izquierda}
              x2={lienzo.ancho - lienzo.derecha}
              y1={cero - valor * escala}
              y2={cero - valor * escala}
              className={valor === 0 ? "erp-cero-linea" : "erp-grid-linea"}
            />
            <text
              x={lienzo.izquierda - 8}
              y={cero - valor * escala}
              className="erp-eje"
              textAnchor="end"
              dominantBaseline="middle"
            >
              {compacto(valor)}
            </text>
          </g>
        ))}
        {meses.map((m, i) => (
          <g key={m.mes} className="erp-grupo">
            <title>
              {`${mesLargo.format(fechaMes(m.mes))}: diferencia ${sol.format(m.diferencia)} (ventas ${sol.format(m.ventas)}, compras ${sol.format(m.compras)})`}
            </title>
            <rect
              x={lienzo.izquierda + i * grupo}
              y={lienzo.arriba}
              width={grupo}
              height={areaAlto}
              className="erp-hit"
            />
            <path
              d={columna(
                lienzo.izquierda + i * grupo + (grupo - barra) / 2,
                cero,
                m.diferencia * escala,
                barra,
              )}
              className={
                m.diferencia >= 0
                  ? "erp-diferencia-favor"
                  : "erp-diferencia-contra"
              }
            />
          </g>
        ))}
        <EjeMeses meses={meses} />
      </svg>
      <TablaMeses meses={meses} />
    </section>
  );
}

function MasVendidos({ datos }: { datos: ResumenDashboard }) {
  const mayor = Math.max(1, ...datos.top_productos.map((p) => p.cantidad));
  return (
    <section className="erp-panel erp-card">
      <h3>
        Más vendidos {datos.anio_en_curso ? "del año" : `de ${datos.anio}`}
      </h3>
      {datos.top_productos.length ? (
        <div className="erp-table-wrap">
          <table className="erp-table erp-ranking">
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
                    <span
                      className="erp-ranking-barra"
                      style={{ width: `${(item.cantidad / mayor) * 100}%` }}
                      aria-hidden="true"
                    />
                  </th>
                  <td>{entero.format(item.cantidad)}</td>
                  <td>{sol.format(item.base)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>
          Sin ventas registradas{" "}
          {datos.anio_en_curso ? "este año" : `en ${datos.anio}`}.
        </p>
      )}
    </section>
  );
}
