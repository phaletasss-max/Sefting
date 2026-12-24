/** Dice cuántos registros hay cuando la lista no los muestra todos (PT-39.2). */
export function AvisoCorte({
  total,
  mostrados,
  detalle,
}: {
  total: number | null | undefined;
  mostrados: number;
  detalle?: string;
}) {
  if (!total || total <= mostrados) return null;
  return (
    <p className="erp-notice" role="status">
      Hay {total} registros y se muestran {mostrados}. {detalle}
    </p>
  );
}
