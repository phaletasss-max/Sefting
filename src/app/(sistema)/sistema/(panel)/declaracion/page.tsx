import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { TablaDatos } from "@/components/sistema/tabla-datos";
import { rutaExportar } from "@/lib/sistema/demo-ruc";
import { datosDeclaracion, situaciones } from "@/lib/sistema/emision-manual";
import {
  nombrePeriodo,
  nombreRegimen,
  periodoActualLima,
  periodoElegido,
} from "@/lib/sistema/regimen";
import { sol } from "@/lib/sistema/taller";
import { numeroVenta } from "@/lib/sistema/ventas";
import { TasaRenta } from "./tasa-renta";

/** PT-14.5: todas las ventas del mes (General) y solo lo emitido en SUNAT (Declaración). */
export default async function Declaracion({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; vista?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol)) notFound();
  const params = await searchParams;
  const actual = periodoActualLima();
  const periodo = periodoElegido(params.periodo, actual);
  const declaracion = params.vista === "declaracion";
  const { data, error } = await client.rpc("declaracion_mensual_erp", {
    p_periodo: periodo,
  });
  const r = datosDeclaracion.safeParse(data);
  const d = !error && r.success ? r.data : null;
  const [anio, mes] = periodo.split("-").map(Number);
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const filas = (d?.filas ?? []).filter(
    (f) =>
      !declaracion || f.situacion === "emitido" || f.situacion === "anulado",
  );
  const enlace = (vista: string) =>
    `/sistema/declaracion?vista=${vista}&periodo=${periodo}`;

  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">FINANZAS</p>
          <h1>{declaracion ? "Declaración" : "General"}</h1>
          <p className="erp-muted">
            {declaracion
              ? "Boletas y facturas emitidas en SUNAT durante el mes, con el IGV y la renta estimados."
              : "Todas las ventas del mes. Las internas se quedan aquí hasta que las pases a facturar."}
          </p>
        </div>
        <nav className="erp-segmentado" aria-label="Vista de ventas">
          <Link
            href={enlace("general")}
            aria-current={declaracion ? undefined : "page"}
          >
            General
          </Link>
          <Link
            href={enlace("declaracion")}
            aria-current={declaracion ? "page" : undefined}
          >
            Declaración
          </Link>
        </nav>
      </header>
      <form className="erp-form erp-inline-form mb-4" method="get">
        <input
          type="hidden"
          name="vista"
          value={declaracion ? "declaracion" : "general"}
        />
        <label>
          Mes{" "}
          <input
            type="month"
            name="periodo"
            defaultValue={periodo}
            max={actual}
            min="2000-01"
            required
          />
        </label>
        <button className="btn btn-outline">Ver</button>
      </form>

      {!d ? (
        <p className="erp-notice mt-4" role="alert">
          No se pudo preparar el resumen del mes. Revisa en Diagnóstico que las
          migraciones estén aplicadas.
        </p>
      ) : (
        <>
          <dl className="erp-kpis">
            {(declaracion
              ? [
                  [
                    "Total emitido",
                    sol.format(d.declaracion.total),
                    `Facturas ${d.declaracion.facturas} · boletas ${d.declaracion.boletas} · notas de crédito ${d.declaracion.notas}`,
                  ],
                  [
                    "Base sin IGV",
                    sol.format(d.declaracion.base),
                    "Base para el pago a cuenta de renta",
                  ],
                  d.declaracion.igv_resultado === null
                    ? ["IGV", "No aplica", "Nuevo RUS paga una cuota fija"]
                    : [
                        d.declaracion.igv_resultado < 0
                          ? "Saldo de IGV a favor (estimado)"
                          : "IGV por pagar (estimado)",
                        sol.format(Math.abs(d.declaracion.igv_resultado)),
                        `Ventas ${sol.format(d.declaracion.igv)} − compras ${sol.format(d.declaracion.igv_compras)}`,
                      ],
                  d.regimen === "NRUS"
                    ? [
                        "Renta",
                        "No aplica",
                        "Incluida en la cuota del Nuevo RUS",
                      ]
                    : [
                        "Renta del mes (estimada)",
                        d.declaracion.renta === null
                          ? "Falta la tasa"
                          : sol.format(d.declaracion.renta),
                        d.tasa_renta === null
                          ? "Regístrala abajo"
                          : `${d.tasa_renta} % de la base`,
                      ],
                ]
              : [
                  [
                    "Total vendido",
                    sol.format(d.general.total),
                    `${d.general.cantidad} ventas`,
                  ],
                  [
                    "Base sin IGV",
                    sol.format(d.general.base),
                    `IGV ${sol.format(d.general.igv)}`,
                  ],
                  [
                    "Emitido en SUNAT",
                    sol.format(d.declaracion.total),
                    "Según la fecha del comprobante",
                  ],
                  [
                    "Sin comprobante emitido",
                    sol.format(d.general.total_sin_emitir),
                    `${d.general.sin_emitir} ventas`,
                  ],
                ]
            ).map(([titulo, valor, nota]) => (
              <div key={titulo} className="erp-panel erp-kpi">
                <dt>{titulo}</dt>
                <dd className="erp-kpi-valor">{valor}</dd>
                <dd className="erp-muted text-sm">{nota}</dd>
              </div>
            ))}
          </dl>

          {!declaracion && d.general.sin_emitir > 0 && (
            <p className="erp-notice mt-4" role="note">
              {d.general.sin_emitir} ventas por{" "}
              {sol.format(d.general.total_sin_emitir)} son internas y no están
              en Declaración. Abre una venta y usa «Pasar a facturar» para
              emitirla. Por ley, el IGV y la renta se calculan sobre todas las
              ventas: revisa con el contador cuáles faltan emitir.
            </p>
          )}

          {declaracion && d.regimen !== "NRUS" && (
            <section className="erp-panel erp-card mt-4">
              <h2>Pago a cuenta de renta</h2>
              <p className="erp-muted text-sm">
                Régimen del mes: {nombreRegimen(d.regimen)}. La tasa depende del
                régimen y de los ingresos del año: regístrala con el dato que te
                dé el contador.
                {d.declaracion.compras_sin_comprobante > 0 &&
                  ` ${d.declaracion.compras_sin_comprobante} compra(s) sin RUC o comprobante del proveedor no descuentan IGV.`}
              </p>
              {profile.rol === "admin" && <TasaRenta tasa={d.tasa_renta} />}
            </section>
          )}

          <section className="erp-panel erp-card mt-4">
            <header className="erp-section-header">
              <h2>
                {declaracion ? "Ventas emitidas" : "Ventas"} ·{" "}
                {nombrePeriodo(periodo)}
              </h2>
              <div className="erp-barra">
                {declaracion ? (
                  <>
                    <Link
                      className="btn btn-outline"
                      href={`/sistema/reportes/registros?periodo=${periodo}`}
                    >
                      Registro de Ventas y Compras
                    </Link>
                    <a
                      className="btn btn-outline"
                      href={`/sistema/reportes/registros/exportar?tipo=ventas&periodo=${periodo}`}
                      download
                    >
                      Exportar a Excel
                    </a>
                  </>
                ) : (
                  <a
                    className="btn btn-outline"
                    href={rutaExportar("/sistema/ventas/exportar", {
                      desde: `${periodo}-01`,
                      hasta: `${periodo}-${ultimo}`,
                    })}
                  >
                    Exportar a Excel
                  </a>
                )}
              </div>
            </header>
            {declaracion && (
              <p className="erp-muted text-sm">
                Se listan las ventas hechas en el mes. Los importes de arriba
                usan la fecha de emisión; el Registro de Ventas tiene el detalle
                por comprobante.
              </p>
            )}
            {filas.length === 0 ? (
              <p>
                {declaracion
                  ? "Ninguna venta de este mes tiene comprobante emitido."
                  : "Sin ventas en este mes."}
              </p>
            ) : (
              <TablaDatos
                id={declaracion ? "declaracion" : "general"}
                titulo={declaracion ? "Ventas emitidas" : "Ventas del mes"}
                archivo={`sefting-${declaracion ? "declaracion" : "general"}-${periodo}`}
                columnas={[
                  { id: "venta", titulo: "Venta", enlace: "ruta", ancho: 14 },
                  { id: "fecha", titulo: "Fecha", tipo: "fecha" },
                  { id: "cliente", titulo: "Cliente", ancho: 36 },
                  { id: "documento", titulo: "Documento" },
                  { id: "base", titulo: "Base", tipo: "dinero", total: true },
                  { id: "igv", titulo: "IGV", tipo: "dinero", total: true },
                  { id: "total", titulo: "Total", tipo: "dinero", total: true },
                  { id: "situacion", titulo: "Situación", tipo: "opcion" },
                ]}
                filas={filas.map((f) => ({
                  venta: numeroVenta(f.numero),
                  fecha: f.fecha,
                  cliente: f.cliente,
                  documento: f.comprobante ?? "Otros · nota de venta",
                  base: f.base,
                  igv: f.igv,
                  total: f.total,
                  situacion: situaciones[f.situacion],
                  ruta: `/sistema/ventas/${f.id}#cpe`,
                }))}
              />
            )}
          </section>
          <p className="erp-muted text-sm mt-3">
            Montos de control interno. El IGV de compras es una estimación sobre
            el total facturado; la declaración la prepara y confirma el
            contador.
          </p>
        </>
      )}
    </>
  );
}
