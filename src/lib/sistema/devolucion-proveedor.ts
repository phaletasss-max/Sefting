import { z } from "zod";
export const lineasDevolucion = z.array(z.object({
  id:z.uuid(), nombre:z.string(), almacen:z.string(),
  recibida:z.number().positive(), devuelta:z.number().nonnegative(), maximo:z.number().nonnegative(),
})).max(20);
export type LineaDevolucion=z.infer<typeof lineasDevolucion>[number];
export const historialDevoluciones=z.array(z.object({
  id:z.uuid(),numero:z.number().int().positive(),referencia:z.string(),motivo:z.string(),fecha:z.string(),
  credito:z.number().finite(),valor_kardex:z.number().finite(),diferencia:z.number().finite(),
}));
