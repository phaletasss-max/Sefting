"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { tiposAsiento, type TipoAsiento } from "@/lib/sistema/contabilidad";
import { mensajeBase, periodo } from "@/lib/sistema/regimen";

export type EstadoContable = {
  error?: string;
  aviso?: string;
  valores?: Record<string, string>;
};

const valoresDe = (form: FormData) =>
  Object.fromEntries(
    [...form.entries()]
      .filter(([, v]) => typeof v === "string")
      .map(([k, v]) => [k, String(v)]),
  );
const codigo = z
  .string()
  .regex(/^[1-9]\d{1,11}$/, "Elige una cuenta del plan de cuentas.");
const motivo = z
  .string()
  .trim()
  .min(3, "Escribe el motivo (3 a 240 caracteres).")
  .max(240, "Escribe el motivo (3 a 240 caracteres).");
const problema = (error: z.ZodError) =>
  error.issues[0]?.message ?? "Revisa los datos.";
const actualizar = () => revalidatePath("/sistema/contabilidad", "layout");

export async function cerrarPeriodo(
  _previo: EstadoContable,
  form: FormData,
): Promise<EstadoContable> {
  const { client } = await requireAccess(true);
  const p = periodo.safeParse(form.get("periodo"));
  if (!p.success) return { error: problema(p.error) };
  const { error } = await client.rpc("cerrar_periodo_contable_erp", {
    p_periodo: p.data,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo cerrar el mes. Reintenta."),
    };
  actualizar();
  return { aviso: "Mes cerrado." };
}

export async function reabrirPeriodo(
  _previo: EstadoContable,
  form: FormData,
): Promise<EstadoContable> {
  const { client } = await requireAccess(true);
  const valores = valoresDe(form);
  const d = z.object({ periodo, motivo }).safeParse(valores);
  if (!d.success) return { error: problema(d.error), valores };
  const { error } = await client.rpc("reabrir_periodo_contable_erp", {
    p_periodo: d.data.periodo,
    p_motivo: d.data.motivo,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo reabrir el mes. Reintenta."),
      valores,
    };
  actualizar();
  return { aviso: "Mes reabierto." };
}

/** Clasifica un movimiento y, si se indica una palabra, crea la regla para los parecidos. */
export async function clasificarOperacion(
  _previo: EstadoContable,
  form: FormData,
): Promise<EstadoContable> {
  const { client } = await requireAccess(true);
  const valores = valoresDe(form);
  const d = z
    .object({
      origen: z.enum(["caja", "banco", "cxp"]),
      id: z.uuid(),
      naturaleza: z.enum(["ingreso", "egreso"]),
      cuenta: codigo,
      con_igv: z.literal("si").optional(),
      palabra: z
        .string()
        .trim()
        .max(60, "La palabra de la regla lleva hasta 60 caracteres.")
        .refine(
          (v) => v === "" || v.length >= 3,
          "La palabra de la regla lleva al menos 3 caracteres.",
        ),
    })
    .safeParse(valores);
  if (!d.success) return { error: problema(d.error), valores };
  const { error } = await client.rpc("clasificar_operacion_erp", {
    p_origen: d.data.origen,
    p_id: d.data.id,
    p_cuenta: d.data.cuenta,
    p_con_igv: d.data.con_igv === "si",
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo clasificar. Reintenta."),
      valores,
    };
  if (d.data.palabra) {
    const regla = await client.rpc("guardar_regla_contable_erp", {
      p_patron: d.data.palabra,
      p_naturaleza: d.data.naturaleza,
      p_cuenta: d.data.cuenta,
      p_activa: true,
    });
    if (regla.error) {
      actualizar();
      return {
        error: `El movimiento quedó clasificado, pero no la regla: ${mensajeBase(regla.error, "créala desde Plan de cuentas.")}`,
        valores,
      };
    }
  }
  actualizar();
  return { aviso: "Clasificado." };
}

const importe = z
  .string()
  .trim()
  .transform((v) => (v === "" ? "0" : v.replace(",", ".")))
  .pipe(
    z
      .string()
      .regex(
        /^\d{1,10}(\.\d{1,2})?$/,
        "Escribe importes con hasta dos decimales.",
      ),
  );

export async function registrarAsiento(
  _previo: EstadoContable,
  form: FormData,
): Promise<EstadoContable> {
  const { client } = await requireAccess(true);
  const d = z
    .object({
      id: z.uuid(),
      fecha: z.iso.date("Indica la fecha del asiento."),
      tipo: z.enum(
        Object.keys(tiposAsiento) as [TipoAsiento, ...TipoAsiento[]],
      ),
      glosa: z
        .string()
        .trim()
        .min(3, "Escribe la glosa (3 a 200 caracteres).")
        .max(200, "Escribe la glosa (3 a 200 caracteres)."),
    })
    .safeParse(valoresDe(form));
  if (!d.success) return { error: problema(d.error) };
  const [cuentas, debe, haber] = ["cuenta", "debe", "haber"].map((k) =>
    form.getAll(k).map(String),
  );
  const lineas = z
    .array(z.object({ cuenta: codigo, debe: importe, haber: importe }))
    .max(60, "El asiento lleva hasta 60 líneas.")
    .safeParse(
      cuentas
        .map((cuenta, i) => ({
          cuenta,
          debe: debe[i] ?? "",
          haber: haber[i] ?? "",
        }))
        // Las líneas de la plantilla que quedaron sin importe no se registran.
        .filter((l) => l.debe.trim() !== "" || l.haber.trim() !== ""),
    );
  if (!lineas.success) return { error: problema(lineas.error) };
  const { error } = await client.rpc("registrar_asiento_manual_erp", {
    p_id: d.data.id,
    p_fecha: d.data.fecha,
    p_tipo: d.data.tipo,
    p_glosa: d.data.glosa,
    p_lineas: lineas.data,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo registrar el asiento. Reintenta."),
    };
  actualizar();
  redirect(
    `/sistema/contabilidad/asientos?periodo=${d.data.fecha.slice(0, 7)}#a-${d.data.id}`,
  );
}

export async function anularAsiento(
  _previo: EstadoContable,
  form: FormData,
): Promise<EstadoContable> {
  const { client } = await requireAccess(true);
  const valores = valoresDe(form);
  const d = z.object({ id: z.uuid(), motivo }).safeParse(valores);
  if (!d.success) return { error: problema(d.error), valores };
  const { error } = await client.rpc("anular_asiento_manual_erp", {
    p_id: d.data.id,
    p_motivo: d.data.motivo,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo anular el asiento. Reintenta."),
      valores,
    };
  actualizar();
  return { aviso: "Asiento anulado." };
}

export async function guardarCuenta(
  _previo: EstadoContable,
  form: FormData,
): Promise<EstadoContable> {
  const { client } = await requireAccess(true);
  const valores = valoresDe(form);
  const d = z
    .object({
      codigo: z
        .string()
        .trim()
        .regex(
          /^[1-9]\d{1,11}$/,
          "El código lleva de 2 a 12 dígitos y empieza con el elemento (1 a 9).",
        ),
      nombre: z
        .string()
        .trim()
        .min(3, "Escribe el nombre de la cuenta (3 a 120 caracteres).")
        .max(120, "Escribe el nombre de la cuenta (3 a 120 caracteres)."),
      activa: z.enum(["si", "no"]),
    })
    .safeParse(valores);
  if (!d.success) return { error: problema(d.error), valores };
  const { error } = await client.rpc("guardar_cuenta_contable_erp", {
    p_codigo: d.data.codigo,
    p_nombre: d.data.nombre,
    p_activa: d.data.activa === "si",
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo guardar la cuenta. Reintenta."),
      valores,
    };
  actualizar();
  return { aviso: `Cuenta ${d.data.codigo} guardada.` };
}

export async function asignarCuenta(
  _previo: EstadoContable,
  form: FormData,
): Promise<EstadoContable> {
  const { client } = await requireAccess(true);
  const valores = valoresDe(form);
  const d = z
    .object({ clave: z.string().regex(/^[a-z_]{2,40}$/), cuenta: codigo })
    .safeParse(valores);
  if (!d.success) return { error: problema(d.error), valores };
  const { error } = await client.rpc("asignar_cuenta_operacion_erp", {
    p_clave: d.data.clave,
    p_cuenta: d.data.cuenta,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo cambiar la cuenta. Reintenta."),
      valores,
    };
  actualizar();
  return { aviso: "Guardado." };
}

export async function guardarRegla(
  _previo: EstadoContable,
  form: FormData,
): Promise<EstadoContable> {
  const { client } = await requireAccess(true);
  const valores = valoresDe(form);
  const d = z
    .object({
      patron: z
        .string()
        .trim()
        .min(3, "La palabra lleva de 3 a 60 caracteres.")
        .max(60, "La palabra lleva de 3 a 60 caracteres."),
      naturaleza: z.enum(["ingreso", "egreso"]),
      cuenta: codigo,
      activa: z.enum(["si", "no"]),
    })
    .safeParse(valores);
  if (!d.success) return { error: problema(d.error), valores };
  const { error } = await client.rpc("guardar_regla_contable_erp", {
    p_patron: d.data.patron,
    p_naturaleza: d.data.naturaleza,
    p_cuenta: d.data.cuenta,
    p_activa: d.data.activa === "si",
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo guardar la regla. Reintenta."),
      valores,
    };
  actualizar();
  return { aviso: "Regla guardada." };
}
