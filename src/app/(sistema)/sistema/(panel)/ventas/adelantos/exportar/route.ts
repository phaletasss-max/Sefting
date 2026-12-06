import { requireAccess } from "@/lib/sistema/auth";
import {
  estadosAdelanto,
  mediosAdelanto,
  rolesVerAdelantos,
} from "@/lib/sistema/adelantos";
import {
  consultaAdelantos,
  filtrosAdelantos,
  type FilaAdelanto,
} from "@/lib/sistema/adelantos-consulta";
import { diaLima } from "@/lib/sistema/cxc";
import { crearXlsx } from "@/lib/sistema/xlsx";

const maximo = 5000;

export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (!rolesVerAdelantos.includes(profile.rol))
    return new Response(null, { status: 404 });
  const f = filtrosAdelantos(Object.fromEntries(new URL(req.url).searchParams));
  const q = await consultaAdelantos(client, f).range(0, maximo - 1);
  if (q.error) return new Response("No se pudo exportar", { status: 500 });
  if ((q.count ?? 0) > maximo)
    return new Response("Filtra por fechas: más de 5000 adelantos", {
      status: 409,
    });
  const filas = (q.data ?? []) as unknown as FilaAdelanto[];
  const bytes = crearXlsx([
    {
      nombre: "Adelantos",
      filas: [
        [
          "Adelanto",
          "Fecha Lima",
          "Cliente",
          "Documento",
          "Medio",
          "Referencia",
          "Importe PEN",
          "Aplicado PEN",
          "Devuelto PEN",
          "Disponible PEN",
          "Estado",
          "Motivo",
          "Registrado por",
        ],
        ...filas.map((a) => [
          a.codigo,
          diaLima(new Date(a.registrado)),
          a.cliente,
          a.documento,
          mediosAdelanto[a.medio as keyof typeof mediosAdelanto] ?? a.medio,
          a.referencia,
          a.importe,
          a.aplicado,
          a.importe_devuelto ?? 0,
          a.disponible,
          estadosAdelanto[a.estado] ?? a.estado,
          a.motivo_liberacion,
          a.registrado_por_nombre,
        ]),
      ],
      anchos: [12, 12, 36, 18, 16, 18, 14, 14, 14, 14, 18, 30, 24],
    },
  ]);
  return new Response(bytes, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="adelantos.xlsx"',
      "Cache-Control": "private, no-store",
    },
  });
}
