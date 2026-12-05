import {
  combustiblesVehiculo,
  transmisionesVehiculo,
  type DatosTecnicos,
} from "@/lib/sistema/vehiculo-ficha";

/** Campos de versión, motor, combustible y transmisión (registro y ficha del vehículo). */
export function CamposTecnicos({
  inicial = {},
}: {
  inicial?: Partial<Record<keyof DatosTecnicos, string | null>>;
}) {
  return (
    <>
      <label>
        Versión
        <input
          name="version"
          maxLength={60}
          placeholder="Ej.: GLI, XEI"
          defaultValue={inicial.version ?? ""}
        />
      </label>
      <label>
        Motor
        <input
          name="motor"
          maxLength={60}
          placeholder="Ej.: 1.5 L 2NR-FE"
          defaultValue={inicial.motor ?? ""}
        />
      </label>
      <label>
        Combustible
        <select name="combustible" defaultValue={inicial.combustible ?? ""}>
          <option value="">Sin indicar</option>
          {combustiblesVehiculo.map(([k, etiqueta]) => (
            <option key={k} value={k}>
              {etiqueta}
            </option>
          ))}
        </select>
      </label>
      <label>
        Transmisión
        <select name="transmision" defaultValue={inicial.transmision ?? ""}>
          <option value="">Sin indicar</option>
          {transmisionesVehiculo.map(([k, etiqueta]) => (
            <option key={k} value={k}>
              {etiqueta}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
