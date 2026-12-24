import "server-only";
import { z } from "zod";
import type { requireAccess } from "./auth";
import { controlContable } from "./contabilidad";
import { bandejaCorreos } from "./correos-enviados";
import { consultarCxc } from "./cxc-consulta";
import { diaLima, filtrosCxc } from "./cxc";
import { inicioDiaLima } from "./demo-ruc";
import { nombrePeriodo } from "./regimen";
import { reporteCxp } from "./reportes-finanzas";
import { leerStockCritico } from "./stock-critico";
import { sol } from "./taller";
import { sumarDias } from "./flujo-caja";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];
export type Pendiente = {
  titulo: string;
  detalle: string;
  cantidad: number;
  /** 0 urgente, 1 esta semana, 2 cuando se pueda. */
  prioridad: 0 | 1 | 2;
  href: string;
  accion: string;
};
/** «falla»: no se pudo consultar. «sin_activar»: su SQL todavía no está aplicado. */
type Resultado = Pendiente[] | "falla" | "sin_activar";
type Revision = {
  nombre: string;
  roles: string[];
  consultar: () => Promise<Resultado>;
};
const plural = (n: number, uno: string, varios: string) =>
  `${n} ${n === 1 ? uno : varios}`;

/** Lo que cada rol puede resolver hoy (PT-36.1), con consultas que ya existen. */
export async function consultarPendientes(client: Client, rol: string) {
  const hoy = diaLima(new Date());
  const contar = async (
    q: PromiseLike<{ count: number | null; error: unknown }>,
    armar: (n: number) => Pendiente,
  ): Promise<Resultado> => {
    const r = await q;
    if (r.error || r.count === null) return "falla";
    return r.count ? [armar(r.count)] : [];
  };
  const cabecera = { count: "exact", head: true } as const;

  const revisiones: Revision[] = [
    {
      nombre: "Cajas sin cerrar",
      roles: ["admin", "caja"],
      consultar: () =>
        contar(
          client
            .from("resumen_turnos_caja")
            .select("id", cabecera)
            .is("cerrada", null)
            .lt("abierta", inicioDiaLima(hoy)),
          (cantidad) => ({
            titulo: "Cajas de días anteriores sin cerrar",
            detalle: `${plural(cantidad, "turno abierto", "turnos abiertos")} desde antes de hoy.`,
            cantidad,
            prioridad: 0,
            href: "/sistema/caja?estado=abierto",
            accion: "Cerrar caja",
          }),
        ),
    },
    {
      nombre: "Pagos a proveedores",
      roles: ["admin", "caja"],
      consultar: async () => {
        const q = await client.rpc("reporte_cxp_erp", {
          p_estado: "pendientes",
        });
        const r = reporteCxp.safeParse(q.data);
        if (q.error || !r.success) return "falla";
        const conSaldo = r.data.filas.filter((f) => f.saldo > 0 && f.vence);
        const vencidas = conSaldo.filter((f) => f.vence! < hoy).length;
        const semana = sumarDias(hoy, 7);
        const pronto = conSaldo.filter(
          (f) => f.vence! >= hoy && f.vence! <= semana,
        );
        const lista: Pendiente[] = [];
        if (r.data.saldo_vencido > 0)
          lista.push({
            titulo: "Pagos vencidos",
            detalle: `${sol.format(r.data.saldo_vencido)} que ya se debían pagar.`,
            cantidad: vencidas,
            prioridad: 0,
            href: "/sistema/cxp",
            accion: "Ver cuentas",
          });
        if (pronto.length)
          lista.push({
            titulo: "Pagos que vencen en 7 días",
            detalle: `${sol.format(pronto.reduce((s, f) => s + f.saldo, 0))} por pagar esta semana.`,
            cantidad: pronto.length,
            prioridad: 1,
            href: "/sistema/cxp",
            accion: "Ver cuentas",
          });
        return lista;
      },
    },
    {
      nombre: "Comprobantes",
      roles: ["admin", "caja"],
      consultar: () =>
        contar(
          client
            .from("ventas_demo_ruc_erp")
            .select("id", cabecera)
            .is("anulada", null)
            .eq("situacion", "por_emitir"),
          (cantidad) => ({
            titulo: "Comprobantes por emitir en SUNAT",
            detalle: `${plural(cantidad, "venta espera", "ventas esperan")} su boleta o factura.`,
            cantidad,
            prioridad: 0,
            href: "/sistema/ventas?comprobante=por_emitir",
            accion: "Emitir",
          }),
        ),
    },
    {
      nombre: "Cotizaciones",
      roles: ["admin", "vendedor", "caja"],
      consultar: () =>
        contar(
          client
            .from("resumen_cotizaciones_erp")
            .select("id", cabecera)
            .eq("por_vencer", true),
          (cantidad) => ({
            titulo: "Cotizaciones por vencer",
            detalle: `${plural(cantidad, "cotización enviada vence", "cotizaciones enviadas vencen")} en 3 días o menos.`,
            cantidad,
            prioridad: 1,
            href: "/sistema/cotizaciones?porVencer=1",
            accion: "Llamar al cliente",
          }),
        ),
    },
    {
      nombre: "Cuentas por cobrar",
      roles: ["admin", "vendedor", "caja"],
      consultar: async () => {
        const q = await consultarCxc(client, filtrosCxc({}), {
          limite: 1,
          desde: 0,
        });
        if (q.estado !== "ok") return "falla";
        const atrasado = q.reporte.saldos.slice(1).reduce((s, v) => s + v, 0);
        const clientes = q.reporte.clientes.filter((c) =>
          c.tramos.slice(1).some((v) => v > 0),
        ).length;
        return atrasado > 0
          ? [
              {
                titulo: "Cobros con más de 30 días",
                detalle: `${sol.format(atrasado)} de ${plural(clientes, "cliente", "clientes")}.`,
                cantidad: clientes,
                prioridad: 1,
                href: "/sistema/cxc",
                accion: "Cobrar",
              },
            ]
          : [];
      },
    },
    {
      nombre: "Mantenimientos",
      roles: ["admin", "vendedor"],
      consultar: async () => {
        const q = await client.rpc("mantenimientos_por_avisar_erp", {
          p_dias: 7,
        });
        const r = z
          .array(z.object({ ultimo_aviso: z.string().nullable() }))
          .safeParse(q.data);
        if (q.error || !r.success) return "falla";
        const cantidad = r.data.filter((m) => !m.ultimo_aviso).length;
        return cantidad
          ? [
              {
                titulo: "Clientes por avisar de su mantenimiento",
                detalle: `${plural(cantidad, "vehículo toca", "vehículos tocan")} en 7 días o ya llegó a su kilometraje.`,
                cantidad,
                prioridad: 1,
                href: "/sistema/taller/recordatorios?dias=7",
                accion: "Avisar",
              },
            ]
          : [];
      },
    },
    {
      nombre: "Stock",
      roles: ["admin", "almacen"],
      consultar: async () => {
        const q = await client.rpc("stock_critico_erp");
        const filas = q.error ? null : leerStockCritico(q.data);
        if (!filas) return "falla";
        return filas.length
          ? [
              {
                titulo: "Repuestos bajo el mínimo",
                detalle: `${plural(filas.length, "repuesto necesita", "repuestos necesitan")} compra.`,
                cantidad: filas.length,
                prioridad: 1,
                href: "/sistema/inventario?bajo=1",
                accion: "Ver repuestos",
              },
            ]
          : [];
      },
    },
    {
      nombre: "Bancos",
      roles: ["admin"],
      consultar: () =>
        contar(
          client.from("operaciones_banco_pendientes").select("id", cabecera),
          (cantidad) => ({
            titulo: "Operaciones sin cuenta bancaria",
            detalle: `${plural(cantidad, "cobro o pago", "cobros o pagos")} por ubicar en su cuenta.`,
            cantidad,
            prioridad: 2,
            href: "/sistema/caja/bancos",
            accion: "Ubicar",
          }),
        ),
    },
    {
      nombre: "Correos",
      roles: ["admin"],
      consultar: async () => {
        // La bandeja trae siempre los inciertos, sean de la fecha que sean.
        const q = await client.rpc("correos_enviados_erp", {
          p_desde: hoy,
          p_hasta: hoy,
        });
        if (q.error)
          return ["PGRST202", "42883"].includes(q.error.code)
            ? "sin_activar"
            : "falla";
        const r = bandejaCorreos.safeParse(q.data);
        if (!r.success) return "falla";
        const cantidad = r.data.filas.filter(
          (f) => f.estado === "incierto",
        ).length;
        return cantidad
          ? [
              {
                titulo: "Correos sin confirmar",
                detalle: `${plural(cantidad, "envío", "envíos")} por buscar en la carpeta Enviados.`,
                cantidad,
                prioridad: 1,
                href: "/sistema/configuracion/correo/enviados",
                accion: "Revisar",
              },
            ]
          : [];
      },
    },
    {
      nombre: "Contabilidad",
      roles: ["admin"],
      consultar: async () => {
        const [a, m] = hoy.split("-").map(Number);
        const anterior = new Date(Date.UTC(a, m - 2, 1))
          .toISOString()
          .slice(0, 7);
        const q = await client.rpc("control_contable_erp", {
          p_periodo: anterior,
        });
        if (q.error)
          return ["PGRST202", "42883"].includes(q.error.code)
            ? "sin_activar"
            : "falla";
        const r = controlContable.safeParse(q.data);
        if (!r.success) return "falla";
        if (r.data.cerrado) return [];
        const faltan = r.data.controles.filter(
          (c) => c.estado === "bloqueo",
        ).length;
        return [
          {
            titulo: `Cerrar ${nombrePeriodo(anterior)}`,
            detalle: faltan
              ? `${plural(faltan, "revisión pendiente", "revisiones pendientes")} antes de cerrar.`
              : "Listo para cerrar y enviar al contador.",
            cantidad: Math.max(faltan, 1),
            prioridad: 2,
            href: `/sistema/contabilidad?periodo=${anterior}`,
            accion: "Revisar",
          },
        ];
      },
    },
  ];
  const mias = revisiones.filter((r) => r.roles.includes(rol));
  const resultados = await Promise.all(
    mias.map((r) => r.consultar().catch((): Resultado => "falla")),
  );
  return {
    pendientes: resultados
      .flatMap((r) => (typeof r === "string" ? [] : r))
      .sort((x, y) => x.prioridad - y.prioridad),
    fallas: mias
      .filter((_, i) => resultados[i] === "falla")
      .map((r) => r.nombre),
  };
}
