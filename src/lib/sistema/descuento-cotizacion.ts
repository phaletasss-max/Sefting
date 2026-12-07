import { z } from "zod";
export const estadoDescuento=z.object({
 revision:z.number().int(),tope:z.number(),bruto:z.number(),descuento:z.number(),
 porcentaje:z.number(),max_linea:z.number(),requiere:z.boolean(),autorizacion_id:z.uuid().nullable(),
 estado:z.enum(["sin_solicitud","obsoleta","pendiente","aprobada","rechazada"]),motivo:z.string().nullable(),
});
export type EstadoDescuento=z.infer<typeof estadoDescuento>;
