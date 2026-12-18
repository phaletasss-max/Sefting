"use client";

import { useActionState, useId } from "react";
import { unidadesSunat } from "@/lib/sistema/catalogo-formulario";
import { guardarArticulo } from "./actions";

export type Articulo = {
  id: string;
  tipo: "almacenable" | "servicio";
  nombre: string;
  categoria: string;
  marca: string;
  descripcion: string;
  unidad: string;
  sku: string | null;
  codigo_barras: string | null;
  costo: number | null;
  precio_minorista: number | null;
  activo: boolean;
  unidad_sunat: string | null;
  stock_minimo: number | null;
  stock_maximo: number | null;
  ubicacion: string | null;
  permite_negativo: boolean;
};

export function FormularioArticulo({
  articulo,
  nuevo,
  categorias = [],
}: {
  articulo: Articulo;
  nuevo: boolean;
  /** Categorías activas de Configuración → Catálogos, ofrecidas como sugerencia. */
  categorias?: string[];
}) {
  const lista = useId();
  const [estado, action, pending] = useActionState(guardarArticulo, {
    error: "",
    ok: "",
  });
  const servicio = articulo.tipo === "servicio";
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={articulo.id} />
      <input type="hidden" name="nuevo" value={nuevo ? "si" : "no"} />
      <input type="hidden" name="tipo" value={articulo.tipo} />
      {servicio && (
        <>
          <input type="hidden" name="marca" value={articulo.marca} />
          <input
            type="hidden"
            name="codigo_barras"
            value={articulo.codigo_barras ?? ""}
          />
        </>
      )}
      <label>
        Nombre{" "}
        <input
          name="nombre"
          required
          minLength={2}
          maxLength={120}
          defaultValue={articulo.nombre}
        />
      </label>
      <label>
        Categoría{" "}
        <input
          name="categoria"
          maxLength={60}
          placeholder="General"
          defaultValue={articulo.categoria}
          list={categorias.length ? lista : undefined}
        />
        {categorias.length > 0 && (
          <datalist id={lista}>
            {categorias.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        )}
      </label>
      {!servicio && (
        <label>
          Marca{" "}
          <input name="marca" maxLength={60} defaultValue={articulo.marca} />
        </label>
      )}
      <label>
        Unidad{" "}
        <input
          name="unidad"
          maxLength={12}
          placeholder={servicio ? "SERV" : "UND"}
          defaultValue={articulo.unidad}
        />
      </label>
      <label>
        Unidad SUNAT{" "}
        <select
          name="unidad_sunat"
          defaultValue={articulo.unidad_sunat ?? (servicio ? "ZZ" : "NIU")}
        >
          {Object.entries(unidadesSunat).map(([codigo, nombre]) => (
            <option key={codigo} value={codigo}>
              {nombre}
            </option>
          ))}
        </select>
      </label>
      {!servicio && (
        <>
          <label>
            Stock mínimo{" "}
            <input
              name="stock_minimo"
              inputMode="decimal"
              pattern="\d{1,10}([.,]\d{1,4})?"
              defaultValue={articulo.stock_minimo ?? ""}
            />
          </label>
          <label>
            Stock máximo{" "}
            <input
              name="stock_maximo"
              inputMode="decimal"
              pattern="\d{1,10}([.,]\d{1,4})?"
              defaultValue={articulo.stock_maximo ?? ""}
            />
          </label>
          <label>
            Ubicación en almacén{" "}
            <input
              name="ubicacion"
              maxLength={60}
              placeholder="Estante A-3"
              defaultValue={articulo.ubicacion ?? ""}
            />
          </label>
          <label>
            Stock negativo{" "}
            <select
              name="permite_negativo"
              defaultValue={articulo.permite_negativo ? "si" : "no"}
            >
              <option value="no">No permitir</option>
              <option value="si">Permitir (excepción)</option>
            </select>
          </label>
        </>
      )}
      <label>
        SKU{" "}
        <input
          name="sku"
          maxLength={40}
          pattern="[A-Za-z0-9._\-]*"
          autoComplete="off"
          defaultValue={articulo.sku ?? ""}
        />
      </label>
      {!servicio && (
        <label>
          Código de barras{" "}
          <input
            name="codigo_barras"
            maxLength={40}
            pattern="[0-9A-Za-z\-]*"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={articulo.codigo_barras ?? ""}
          />
        </label>
      )}
      <label>
        Costo (S/){" "}
        <input
          name="costo"
          inputMode="decimal"
          pattern="\d{1,8}(\.\d{1,2})?"
          defaultValue={articulo.costo ?? ""}
        />
      </label>
      <label>
        Precio de venta con IGV (S/){" "}
        <input
          name="precio"
          inputMode="decimal"
          pattern="\d{1,8}(\.\d{1,2})?"
          defaultValue={articulo.precio_minorista ?? ""}
        />
      </label>
      <label>
        Estado{" "}
        <select name="activo" defaultValue={articulo.activo ? "si" : "no"}>
          <option value="si">Activo</option>
          <option value="no">Inactivo</option>
        </select>
      </label>
      <label>
        Descripción{" "}
        <textarea
          name="descripcion"
          maxLength={500}
          rows={2}
          defaultValue={articulo.descripcion}
        />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          {nuevo
            ? `Registrar ${servicio ? "servicio" : "producto"}`
            : "Guardar cambios"}
        </button>
      </div>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </form>
  );
}
