"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

const importe = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const cierre = z.object({
  mes: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/),
  ventas_netas: importe,
  costo_ventas: importe,
  gastos_operativos: importe,
});

export async function guardarResultado(form: FormData) {
  const { client } = await requireAccess(true);
  const parsed = cierre.safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect("/sistema?resultado=invalido#resultados");

  const { mes, ...importes } = parsed.data;
  const { error } = await client
    .from("resultados_mensuales")
    .upsert({ mes: `${mes}-01`, ...importes }, { onConflict: "mes" });
  redirect(
    `/sistema?mes=${mes}&resultado=${error ? "error" : "guardado"}#resultados`,
  );
}
