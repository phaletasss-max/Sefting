import {z} from "zod";
const importe=z.number().finite().nonnegative().max(99999999999999);
const orden=z.object({id:z.uuid(),numero:z.number().int().positive(),vence:z.iso.date().nullable(),saldo:importe,saldo_favor:importe});
const proveedor=z.object({id:z.uuid(),proveedor:z.string(),deuda:importe,credito:importe,posible:importe,cantidad:z.number().int().nonnegative(),ordenes:z.array(orden).max(50)});
const esquema=z.object({cantidad:z.number().int().nonnegative(),deuda:importe,credito:importe,posible:importe,proveedores:z.array(proveedor).max(100)});
const centavos=(n:number)=>Math.round(n*100);
export function leerConciliacionProveedor(raw:unknown){
 const r=esquema.safeParse(raw);
 if(!r.success)return null;
 const d=r.data;
 if(d.proveedores.length!==Math.min(d.cantidad,100)||centavos(d.posible)>Math.min(centavos(d.deuda),centavos(d.credito)))return null;
 if(new Set(d.proveedores.map(p=>p.id)).size!==d.proveedores.length)return null;
 for(const p of d.proveedores){
  if(p.credito<=0||centavos(p.posible)!==Math.min(centavos(p.deuda),centavos(p.credito))||p.ordenes.length!==Math.min(p.cantidad,50))return null;
  if(new Set(p.ordenes.map(o=>o.id)).size!==p.ordenes.length||p.ordenes.some(o=>(o.saldo>0)===(o.saldo_favor>0)))return null;
  for(const [k,k2] of [["deuda","saldo"],["credito","saldo_favor"]] as const){
   const suma=p.ordenes.reduce((n,o)=>n+centavos(o[k2]),0);
   if(suma>centavos(p[k])||(p.cantidad===p.ordenes.length&&suma!==centavos(p[k])))return null;
  }
 }
 for(const k of ["deuda","credito","posible"] as const){
  const suma=d.proveedores.reduce((n,p)=>n+centavos(p[k]),0);
  if(suma>centavos(d[k])||(d.cantidad===d.proveedores.length&&suma!==centavos(d[k])))return null;
 }
 return d;
}
