import { numeroVenta } from "@/lib/sistema/ventas";
import { requireAccess } from "@/lib/sistema/auth";
import { consultarCxc } from "@/lib/sistema/cxc-consulta";
import { filtrosCxc, tramos, diaLima } from "@/lib/sistema/cxc";
import { crearXlsx } from "@/lib/sistema/xlsx";
import { renderCxc } from "@/lib/sistema/reportes-finanzas";

const maximo = 10000;

export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor", "caja"].includes(profile.rol))
    return new Response(null, { status: 404 });
  const f = filtrosCxc(Object.fromEntries(new URL(req.url).searchParams));
  const pdf = new URL(req.url).searchParams.get("formato") === "pdf";
  const q = await consultarCxc(client, f, {
    limite: pdf ? 1 : maximo,
    desde: 0,
  });
  if (q.estado !== "ok")
    return new Response("Reporte no disponible", { status: 500 });
  const r = q.reporte;
  if (pdf) {
    if (r.clientes.length > 1000)
      return new Response("Más de 1000 grupos: filtra por cliente o tramo", {
        status: 409,
      });
    return new Response(Buffer.from(await renderCxc(r)), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="cuentas-por-cobrar.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (r.cantidad > maximo)
    return new Response("Más de 10000 ventas: filtra por cliente o tramo", {
      status: 409,
    });
  const bytes = crearXlsx([
    {
      nombre: "Resumen",
      filas: [
        ["Corte", "Vista", "Moneda", "Saldo total", "Saldo filtrado"],
        [
          r.corte,
          r.vista === "ruc" ? "Declaración" : "General",
          "PEN",
          r.total,
          r.total_filtrado,
        ],
        ["Antigüedad desde la fecha de venta (Lima)"],
        ["Cliente", "Documento", ...tramos, "Total", "Saldo a favor"],
        ...r.clientes.map((c) => [
          c.cliente + (c.cliente_id ? "" : " (sin cliente registrado)"),
          c.documento,
          ...c.tramos,
          c.total,
          c.saldo_favor,
        ]),
      ],
      anchos: [42, 16, 16, 16, 16, 16, 16, 16],
    },
    {
      nombre: "Ventas pendientes",
      filas: [
        [
          "Venta",
          "Cliente",
          "Documento",
          "Placa",
          "Fecha Lima",
          "Días",
          "Tramo",
          "Total PEN",
          "Saldo PEN",
        ],
        ...r.ventas.map((v) => [
          numeroVenta(v.numero),
          v.cliente,
          v.documento,
          v.placa,
          diaLima(new Date(v.registrada)),
          v.dias,
          tramos[v.tramo],
          v.total,
          v.saldo,
        ]),
      ],
      anchos: [15, 40, 20, 14, 15, 10, 12, 16, 16],
    },
  ]);
  return new Response(bytes, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="cuentas-por-cobrar.xlsx"',
      "Cache-Control": "private, no-store",
    },
  });
}
