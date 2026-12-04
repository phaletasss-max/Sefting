import { requireAccess } from "@/lib/sistema/auth";
import { consultarCxc } from "@/lib/sistema/cxc-consulta";
import { filtrosCxc, tramos, diaLima } from "@/lib/sistema/cxc";
import { crearXlsx } from "@/lib/sistema/xlsx";
export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor", "caja"].includes(profile.rol))
    return new Response(null, { status: 404 });
  const f = filtrosCxc(Object.fromEntries(new URL(req.url).searchParams)),
    q = await consultarCxc(client, f);
  if (q.estado !== "ok")
    return new Response("Reporte no disponible", {
      status: q.estado === "limite" ? 409 : 500,
    });
  const r = q.reporte;
  const bytes = crearXlsx([
    {
      nombre: "Resumen",
      filas: [
        ["Corte", "PEN", "Saldo sin filtros", "Saldo filtrado"],
        [q.hoy, "PEN", r.total / 100, r.totalFiltrado / 100],
        ["Antigüedad desde venta, no vencimiento contractual"],
        ["Cliente", ...tramos, "Total"],
        ...r.clientes.map((c) => [
          c.cliente + (c.clienteId ? "" : " (sin vínculo)"),
          ...c.tramos.map((n) => n / 100),
          c.total / 100,
        ]),
      ],
      anchos: [42, 18, 18, 18, 18, 18],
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
          "Total PEN",
          "Saldo PEN",
        ],
        ...r.filtradas.map((v) => [
          "NV-" + v.numero,
          v.cliente,
          v.documento,
          v.placa,
          diaLima(new Date(v.registrada)),
          v.dias,
          v.total,
          v.centimos / 100,
        ]),
      ],
      anchos: [15, 40, 20, 14, 15, 12, 18, 18],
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
