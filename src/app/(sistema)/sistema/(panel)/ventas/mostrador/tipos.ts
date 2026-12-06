export type ProductoMostrador = {
  producto_id: string;
  nombre: string;
  unidad: string;
  almacen: string;
  /** Disponible para vender: físico − reservado. */
  existencia: number;
  precio: number;
  /** Saldo físico y reservado (PT-04.3); ausentes en las ventas retomadas. */
  fisico?: number;
  reservado?: number;
};

export type ResultadoBusqueda = {
  productos: ProductoMostrador[];
  aviso: string;
};
