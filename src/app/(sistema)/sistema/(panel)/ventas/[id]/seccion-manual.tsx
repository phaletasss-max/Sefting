import type { ReactNode } from "react";
import type { ComprobantesPermitidos } from "@/lib/sistema/comprobantes-regimen";
import type { EmisionManual, SerieManual } from "@/lib/sistema/emision-manual";
import { posibleDetraccion } from "@/lib/sistema/cpe/reglas";
import { sol } from "@/lib/sistema/taller";
import {
  CancelarManual,
  CorregirManual,
  DeshacerManual,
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
  series,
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
  /** Series para elegir al registrar, con el número que sigue. */
  series: SerieManual[];
  lineas: {
    id: string | number;
    tipo: string;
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
            <DeshacerManual venta={venta} />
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
    const detraccion = posibleDetraccion(
      preparada.tipo,
      Number(totales.total),
      lineas,
    );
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
          {detraccion !== null && (
            <p className="erp-notice mt-3" role="note">
              Esta factura incluye servicio y pasa de S/ 700: puede estar sujeta
              a detracción del 12 % (unos {sol.format(detraccion)} que el
              cliente deposita en el Banco de la Nación). Confírmalo con el
              contador antes de emitirla y, si corresponde, marca «Operación
              sujeta a detracción» en el portal.
            </p>
          )}
        </div>
        <div>
          <h3>2. Elige la serie y registra el número que dio SUNAT</h3>
          <p className="erp-muted text-sm">
            Recién aquí la venta entra en Declaración. Después podrás subir el
            PDF y el XML de SUNAT para entregarlos al cliente.
          </p>
          <RegistrarManual
            venta={venta}
            factura={factura}
            hoy={hoy}
            series={series}
          />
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
        Esta venta es interna: solo está en General y no tiene boleta ni
        factura. Para que entre en Declaración, pásala a facturar, emite el
        comprobante en SUNAT y registra su serie y número.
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
