import {z} from "zod";
export const contextoAdicional=z.object({orden:z.uuid(),visita:z.uuid(),principal:z.uuid(),revision:z.number().int().positive(),
 cliente:z.string(),vehiculo:z.string(),codigo:z.string(),version:z.number().int().positive(),estado_ot:z.string()});
const monto=z.number().nonnegative().finite();
export const borradoresAdicionales=z.array(z.object({
 id:z.uuid(),principal:z.uuid(),revision:z.number().int().positive(),creado:z.string(),subtotal:monto,igv:monto,total:monto,
 vigencia:z.number().int(),condiciones:z.string(),garantia:z.string(),estado:z.enum(["borrador","enviada","aprobada","rechazada"]),enviada:z.string().nullable().optional(),vence:z.string().nullable().optional(),resuelta:z.string().nullable().optional(),firmante:z.string().nullable().optional(),motivo:z.string().nullable().optional(),aprobadas:z.array(z.number().int().positive()).optional().default([]),
 lineas:z.array(z.object({orden:z.number().int(),descripcion:z.string(),unidad:z.string(),cantidad:z.number().positive(),subtotal:monto,igv:monto,total:monto})).min(1).max(100),
}).refine(b=>Math.round((b.subtotal+b.igv)*100)===Math.round(b.total*100)&&b.lineas.reduce((s,l)=>s+Math.round(l.total*100),0)===Math.round(b.total*100))).max(100);

export type AdicionalOT=z.infer<typeof borradoresAdicionales>[number];

export const alcanceConsolidado=z.object({
 orden:z.uuid(),principal:z.uuid(),revision:z.number().int().positive(),estado_ot:z.string(),habilitado:z.boolean(),
 pendientes:z.number().int().nonnegative(),obsoletos:z.number().int().nonnegative(),subtotal:monto,igv:monto,total:monto,
 lineas:z.array(z.object({origen:z.enum(["principal","adicional"]),documento:z.uuid(),orden:z.number().int().positive(),
   clave:z.string().min(1),descripcion:z.string(),unidad:z.string(),producto_id:z.string().nullable(),
   tipo:z.enum(["almacenable","servicio"]).nullable(),cantidad:z.number().positive(),
   subtotal:monto,igv:monto,total:monto,autorizada:z.boolean()})).max(10100),
 consumos:z.array(z.object({producto_id:z.string(),unidad:z.string(),autorizada:monto,consumida:monto})),
}).refine(r=>new Set(r.lineas.map(l=>l.clave)).size===r.lineas.length&&
 ["subtotal","igv","total"].every(k=>r.lineas.filter(l=>l.autorizada).reduce((s,l)=>s+Math.round(l[k as "subtotal"|"igv"|"total"]*100),0)===Math.round(r[k as "subtotal"|"igv"|"total"]*100)));
export type AlcanceConsolidado=z.infer<typeof alcanceConsolidado>;
