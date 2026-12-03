export type ProductoMostrador = {
  producto_id: string;
  nombre: string;
  unidad: string;
  almacen: string;
  existencia: number;
  precio: number;
};

export type ResultadoBusqueda = {
  productos: ProductoMostrador[];
  aviso: string;
};
