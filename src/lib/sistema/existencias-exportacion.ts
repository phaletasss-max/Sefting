import { numero } from "./exportar.ts";
import type { Hoja } from "./xlsx.ts";

/** Fila de exportar_existencias_erp: las mismas cantidades que la pantalla de Existencias. */
export type FilaExistencia = {
  codigo: string;
  nombre: string;
  categoria: string;
  marca: string;
  unidad: string;
  fisico: number | string;
  reservado: number | string;
  disponible: number | string;
};

/** Hoja de Excel de existencias: físico, reservado y disponible (físico − reservado). */
export function hojaExistencias(filas: FilaExistencia[]): Hoja {
  return {
    nombre: "Existencias",
    filas: [
      [
        "Código",
        "Producto",
        "Categoría",
        "Marca",
        "Unidad",
        "Físico",
        "Reservado",
        "Disponible",
      ],
      ...filas.map((p) => [
        p.codigo,
        p.nombre,
        p.categoria,
        p.marca,
        p.unidad,
        numero(p.fisico),
        numero(p.reservado),
        numero(p.disponible),
      ]),
    ],
    anchos: [20, 44, 22, 18, 10, 12, 12, 12],
  };
}
