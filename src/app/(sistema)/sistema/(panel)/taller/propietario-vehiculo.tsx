"use client";

import { useState } from "react";
import { BuscarCliente, type ClienteInicial } from "./buscar-cliente";

/** Propietario del vehículo nuevo: uno del directorio o los datos para crearlo. */
export function PropietarioVehiculo({
  inicial,
}: {
  inicial: ClienteInicial | null;
}) {
  const [propietario, elegirPropietario] = useState(inicial);
  return (
    <>
      <BuscarCliente
        name="cliente_id"
        etiqueta="Propietario registrado"
        inicial={inicial}
        alElegir={elegirPropietario}
      />
      {!propietario && (
        <>
          <p className="erp-muted text-sm">
            Si no está en el directorio, escribe sus datos.
          </p>
          <label>
            DNI o RUC
            <input name="documento" maxLength={25} />
          </label>
          <label>
            Nombre del propietario nuevo
            <input name="nombre" maxLength={120} />
          </label>
          <label>
            Teléfono
            <input name="telefono" type="tel" maxLength={25} />
          </label>
        </>
      )}
    </>
  );
}
