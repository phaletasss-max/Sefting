import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requireAccess } from "@/lib/sistema/auth";
import { TablaDatos } from "@/components/sistema/tabla-datos";
import {
  nombrePeriodo,
  nombreRegimen,
  periodoActualLima,
  periodoElegido,
} from "@/lib/sistema/regimen";
import {
  registroCompras,
  registroVentas,
  tiposComprobante,
} from "@/lib/sistema/registros-tributarios";
import { sol } from "@/lib/sistema/taller";

export default async function RegistrosTributarios({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol)) notFound();
  const actual = periodoActualLima();
  const periodo = periodoElegido((await searchParams).periodo, actual);
  const [v, c] = await Promise.all([
    client.rpc("registro_ventas_erp", { p_periodo: periodo }),
    client.rpc("registro_compras_erp", { p_periodo: periodo }),
  ]);
  const ventas = registroVentas.safeParse(v.data);
  const compras = registroCompras.safeParse(c.data);
  const datos = ventas.success ? ventas.data : null;
  const exportar = (tipo: string) =>
    `/sistema/reportes/registros/exportar?tipo=${tipo}&periodo=${periodo}`;

  return (
    <>
      <Link className="underline" href="/sistema/reportes">
        Volver a reportes
      </Link>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">GESTIÓN</p>
          <h1>Registro de Ventas y de Compras</h1>
          <p className="erp-muted">
            Comprobantes del periodo para revisión del contador. Usa el régimen
            que regía en el mes elegido.
          </p>
        </div>
        <form className="erp-form erp-inline-form" method="get">
          <label>
            Periodo{" "}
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
      </header>

      {!ventas.success || !compras.success ? (
        <p className="erp-notice" role="alert">
          No se pudieron preparar los registros. Revisa en Diagnóstico que las
          migraciones estén aplicadas.
        </p>
      ) : (
        <>
          <section className="erp-panel erp-card">
            <h2>
              {nombrePeriodo(periodo)} · {nombreRegimen(datos?.regimen)}
            </h2>
            {datos?.aplica ? (
              <p className="erp-muted text-sm">
                Exporta a Excel para que el contador lo revise. El formato
                oficial (PLE o SIRE) se definirá con el contador; los totales
                cuadrarán con lo aceptado por el proveedor electrónico cuando
                esté homologado (PT-14.1).
              </p>
            ) : (
              <p className="erp-notice" role="status">
                {datos?.regimen === "NRUS"
                  ? "Con Nuevo RUS no se llevan el Registro de Ventas ni el de Compras. Los datos se muestran solo como referencia."
                  : "La empresa no tenía régimen registrado en este periodo: confirma con el contador qué registros corresponden."}
              </p>
            )}
          </section>

          <section className="erp-panel erp-card" aria-labelledby="rv">
            <header className="erp-section-header">
              <div>
                <h2 id="rv">Registro de Ventas</h2>
                <p className="erp-muted text-sm">
                  {ventas.data.cantidad} comprobante(s) · aceptados: base{" "}
                  {sol.format(ventas.data.base)}, IGV{" "}
                  {sol.format(ventas.data.igv)}, total{" "}
                  {sol.format(ventas.data.total)}
                  {ventas.data.no_aceptados > 0 &&
                    ` · ${ventas.data.no_aceptados} sin aceptar (no suman)`}
                </p>
              </div>
              {ventas.data.aplica && ventas.data.cantidad > 0 && (
                <a
                  className="btn btn-outline"
                  href={exportar("ventas")}
                  download
                >
                  <Download size={16} aria-hidden="true" />
                  Exportar a Excel
                </a>
              )}
            </header>
            {ventas.data.filas.length === 0 ? (
              <p>Sin comprobantes emitidos en producción en este periodo.</p>
            ) : (
              <TablaDatos
                id="registro-ventas"
                titulo="Registro de Ventas"
                archivo={`sefting-registro-ventas-${periodo}`}
                columnas={[
                  { id: "fecha", titulo: "Fecha", tipo: "fecha" },
                  { id: "tipo", titulo: "Tipo", tipo: "opcion" },
                  { id: "comprobante", titulo: "Comprobante", ancho: 18 },
                  { id: "cliente", titulo: "Cliente", ancho: 36 },
                  { id: "documento", titulo: "RUC o DNI" },
                  { id: "base", titulo: "Base", tipo: "dinero", total: true },
                  { id: "igv", titulo: "IGV", tipo: "dinero", total: true },
                  { id: "total", titulo: "Total", tipo: "dinero", total: true },
                  { id: "estado", titulo: "Estado", tipo: "opcion" },
                  { id: "modifica", titulo: "Modifica a", oculta: true },
                  { id: "nota", titulo: "Nota de crédito", oculta: true },
                  {
                    id: "venta",
                    titulo: "Venta",
                    tipo: "numero",
                    oculta: true,
                  },
                ]}
                filas={ventas.data.filas.map((f) => ({
                  fecha: f.fecha,
                  tipo: tiposComprobante[f.tipo],
                  comprobante: `${f.serie}-${f.numero}`,
                  cliente: f.receptor,
                  documento: f.documento,
                  base: f.base,
                  igv: f.igv,
                  total: f.total,
                  estado: f.estado,
                  modifica: f.modifica,
                  nota: f.nota_credito,
                  venta: f.venta,
                }))}
              />
            )}
            {ventas.data.no_aceptados > 0 && (
              <p className="erp-muted text-sm">
                El total de la tabla suma todas las filas visibles: filtra el
                estado «aceptado» para comparar con el resumen.
              </p>
            )}
          </section>

          <section className="erp-panel erp-card" aria-labelledby="rc">
            <header className="erp-section-header">
              <div>
                <h2 id="rc">Registro de Compras</h2>
                <p className="erp-muted text-sm">
                  {compras.data.cantidad} compra(s) recibida(s) · total{" "}
                  {sol.format(compras.data.total)}
                  {compras.data.sin_referencia > 0 &&
                    ` · ${compras.data.sin_referencia} sin comprobante del proveedor`}
                </p>
              </div>
              {compras.data.aplica && compras.data.cantidad > 0 && (
                <a
                  className="btn btn-outline"
                  href={exportar("compras")}
                  download
                >
                  <Download size={16} aria-hidden="true" />
                  Exportar a Excel
                </a>
              )}
            </header>
            {compras.data.igv_estimado && (
              <p className="erp-muted text-sm">
                El ERP aún no guarda el IGV de cada compra: la base y el IGV se
                estiman sobre el total facturado. Revísalos con el comprobante
                del proveedor.
              </p>
            )}
            {compras.data.filas.length === 0 ? (
              <p>Sin compras recibidas en este periodo.</p>
            ) : (
              <TablaDatos
                id="registro-compras"
                titulo="Registro de Compras"
                archivo={`sefting-registro-compras-${periodo}`}
                columnas={[
                  { id: "fecha", titulo: "Fecha", tipo: "fecha" },
                  { id: "orden", titulo: "Orden" },
                  { id: "proveedor", titulo: "Proveedor", ancho: 36 },
                  { id: "ruc", titulo: "RUC" },
                  { id: "referencia", titulo: "Comprobante" },
                  { id: "vence", titulo: "Vence", tipo: "fecha", oculta: true },
                  { id: "base", titulo: "Base", tipo: "dinero", total: true },
                  { id: "igv", titulo: "IGV", tipo: "dinero", total: true },
                  { id: "total", titulo: "Total", tipo: "dinero", total: true },
                ]}
                filas={compras.data.filas.map((f) => ({
                  fecha: f.fecha,
                  orden: `OC-${f.orden}`,
                  proveedor: f.proveedor,
                  ruc: f.documento,
                  referencia: f.referencia,
                  vence: f.vence,
                  base: f.base,
                  igv: f.igv,
                  total: f.total,
                }))}
              />
            )}
          </section>
        </>
      )}
    </>
  );
}
