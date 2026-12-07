import { z } from "zod";

export const pendientesRecepcion = z.array(z.object({
  id: z.uuid(),
  nombre: z.string(),
  almacen: z.string(),
  pedida: z.number().positive(),
  recibida: z.number().nonnegative(),
  pendiente: z.number().nonnegative(),
}));
export type PendienteRecepcion = z.infer<typeof pendientesRecepcion>[number];

export function lineasRecepcion(form: FormData) {
  const ids=form.getAll("linea");
  const cantidades=form.getAll("cantidad");
  if(ids.length!==cantidades.length || ids.length>20) return null;
  const filas=ids.map((linea,i)=>({linea,cantidad:cantidades[i]}));
  const parsed=z.array(z.object({
    linea:z.uuid(),
    cantidad:z.string().regex(/^\d{1,5}(\.\d{1,3})?$/),
  })).safeParse(filas);
  if(!parsed.success || new Set(parsed.data.map(l=>l.linea)).size!==ids.length)return null;
  const positivas=parsed.data.filter(l=>Number(l.cantidad)>0);
  return positivas.length?positivas:null;
}

export const historialRecepciones=z.object({
  cantidad:z.number().int().nonnegative(),
  recepciones:z.array(z.object({
    id:z.uuid(),fecha:z.string(),operador:z.string(),referencia:z.string().nullable(),completa:z.boolean(),
    lineas:z.array(z.object({id:z.uuid(),nombre:z.string(),almacen:z.string(),cantidad:z.number().positive()})).min(1).max(20),
  })).max(100),
});
export function claveRecepcion(compra:string,lineas:PendienteRecepcion[]){
  return compra+":"+JSON.stringify(lineas.map(l=>[l.id,l.recibida,l.pendiente]));
}
