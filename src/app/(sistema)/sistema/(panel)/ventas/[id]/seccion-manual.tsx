import type { ReactNode } from "react";
import type { ComprobantesPermitidos } from "@/lib/sistema/comprobantes-regimen";
import type { EmisionManual } from "@/lib/sistema/emision-manual";
import { sol } from "@/lib/sistema/taller";
import {
  CancelarManual,
  CorregirManual,
  NotaManual,
  PrepararManual,
  RegistrarManual,
} from "./emision-manual";
import { Desplegable } from "@/components/sistema/desplegable";

const unitario = new Intl.NumberFormat("es-PE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});

/** PT-14.5: preparar en el ERP → emitir en SUNAT con Clave SOL → registrar los datos oficiales. */
export function SeccionManual({
  venta,
  cliente,
  documento,
  anulada,
  saldo,
  credito,
  permitidos,
  preparada,
  comprobante,
  tieneNota,
  lineas,
  totales,
  hoy,
  correo,
}: {
  venta: string;
  cliente: string;
  documento: string | null;
  anulada: boolean;
  saldo: number;
  credito: boolean;
  permitidos: ComprobantesPermitidos;
  preparada: EmisionManual | null;
  comprobante: {
    tipo: string;
    serie: string;
    numero: number;
    fecha_emision: string;
    mensaje: string | null;
    estado: string;
  } | null;
  tieneNota: boolean;
  lineas: {
    id: string | number;
    descripcion: string;
    cantidad: number;
    subtotal: number;
  }[];
  totales: { subtotal: number; igv: number; total: number };
  hoy: string;
  correo: ReactNode;
}) {
  if (comprobante) {
    const factura = comprobante.tipo === "factura";
    const editable =
      !anulada && !tieneNota && comprobante.estado === "aceptado";
    return (
      <div className="space-y-3">
        <p>
          <strong>
            {factura ? "Factura" : "Boleta"} {comprobante.serie}-
            {comprobante.numero}
          </strong>{" "}
          · emitida el{" "}
          {comprobante.fecha_emision.split("-").reverse().join("/")}
        </p>
        <p className="erp-muted text-sm">{comprobante.mensaje}</p>
        {!anulada && correo}
        {editable && (
          <div className="erp-barra">
            <CorregirManual
              venta={venta}
              factura={factura}
              hoy={hoy}
              serie={comprobante.serie}
              numero={comprobante.numero}
              fecha={comprobante.fecha_emision}
            />
            <NotaManual venta={venta} factura={factura} hoy={hoy} />
          </div>
        )}
        {tieneNota && !anulada && (
          <p role="status">
            La nota de crédito está registrada. Devuelve el dinero o anula la
            venta para regresar los repuestos al almacén.
          </p>
        )}
      </div>
    );
  }
  if (anulada)
    return <p className="erp-muted">Una venta anulada no se factura.</p>;
  if (preparada) {
    const factura = preparada.tipo === "factura";
    return (
      <div className="space-y-4">
        <div>
          <h3>1. Emite {factura ? "la factura" : "la boleta"} en SUNAT</h3>
          <p className="erp-muted text-sm">
            Entra con la Clave SOL de la empresa y copia estos datos. El
            documento del ERP es un borrador: el que vale es el que emite SUNAT.
          </p>
          <a
            className="btn btn-outline"
            href="https://www.sunat.gob.pe/sol.html"
            target="_blank"
            rel="noreferrer"
          >
            Abrir SUNAT Operaciones en Línea
          </a>
          <dl className="erp-datos mt-3">
            <div>
              <dt>{factura ? "RUC" : "DNI"}</dt>
              <dd>
                {preparada.documento === "00000000"
                  ? "Cliente sin identificar"
                  : preparada.documento}
              </dd>
            </div>
            <div>
              <dt>{factura ? "Razón social" : "Cliente"}</dt>
              <dd>{preparada.receptor}</dd>
            </div>
            {preparada.direccion && (
              <div>
                <dt>Dirección</dt>
                <dd>{preparada.direccion}</dd>
              </div>
            )}
            <div>
              <dt>Forma de pago</dt>
              <dd>{credito ? "Crédito" : "Contado"}</dd>
            </div>
          </dl>
          <div className="erp-table-wrap mt-3">
            <table className="erp-table">
              <thead>
                <tr>
                  <th scope="col">Descripción</th>
                  <th scope="col" className="erp-num">
                    Cantidad
                  </th>
                  <th scope="col" className="erp-num">
                    Valor unitario sin IGV
                  </th>
                  <th scope="col" className="erp-num">
                    Subtotal sin IGV
                  </th>
                </tr>
              </thead>
              <tbody>
                {lineas.map((l) => (
                  <tr key={l.id}>
                    <td>{l.descripcion}</td>
                    <td className="erp-num">{l.cantidad}</td>
                    <td className="erp-num">
                      {unitario.format(Number(l.subtotal) / Number(l.cantidad))}
                    </td>
                    <td className="erp-num">{sol.format(l.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2">
            Base {sol.format(totales.subtotal)} · IGV {sol.format(totales.igv)}{" "}
            · <strong>Total {sol.format(totales.total)}</strong>
          </p>
        </div>
        <div>
          <h3>2. Registra los datos que dio SUNAT</h3>
          <p className="erp-muted text-sm">
            Cópialos del comprobante emitido. Después podrás subir su PDF y XML
            para entregarlos al cliente.
          </p>
          <RegistrarManual venta={venta} factura={factura} hoy={hoy} />
        </div>
        <div className="erp-barra">
          <Desplegable etiqueta="Cambiar datos del cliente">
            <PrepararManual
              venta={venta}
              cliente={cliente}
              documento={documento}
              permitidos={permitidos}
              credito={credito}
              actual={preparada}
            />
          </Desplegable>
          <CancelarManual venta={venta} />
        </div>
      </div>
    );
  }
  if (saldo > 0 && !credito)
    return (
      <p className="erp-muted">
        Registra el cobro completo antes de preparar la boleta o factura, o, si
        administración autoriza crédito, cambia la condición de pago.
      </p>
    );
  return (
    <>
      <p className="erp-muted">
        Modo manual: prepara aquí los datos, emite el comprobante en el portal
        de SUNAT y registra su número.
      </p>
      <PrepararManual
        venta={venta}
        cliente={cliente}
        documento={documento}
        permitidos={permitidos}
        credito={credito}
      />
    </>
  );
}
