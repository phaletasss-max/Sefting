import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { rolesRegistrarVenta } from "@/lib/sistema/ventas";
import {
  leerRetomada,
  leerSuspendidas,
} from "@/lib/sistema/ventas-suspendidas";
import {
  FormularioAnularSuspendida,
  FormularioMostrador,
  type Linea,
} from "./formulario";

const avisos: Record<string, string> = {
  suspendida:
    "Venta suspendida: quedó guardada sin cobrar, sin mover stock y sin tocar la caja.",
  anulada: "Venta suspendida anulada.",
};

export default async function Mostrador({
  searchParams,
}: {
  searchParams: Promise<{ cliente?: string; retomar?: string; aviso?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!rolesRegistrarVenta.includes(profile.rol)) notFound();
  const filtros = await searchParams;
  const id = z.uuid().safeParse(filtros.cliente);
  const resultado = id.success
    ? await client
        .from("clientes")
        .select("id,nombre")
        .eq("id", id.data)
        .eq("activo", true)
        .maybeSingle()
    : null;
  const cliente = resultado?.data;
  const clienteInvalido = filtros.cliente !== undefined && !cliente;

  // Retomar una venta suspendida (PT-09.1): la base devuelve precio y stock actuales.
  let idVenta: string = randomUUID();
  const inicial: Linea[] = [];
  let avisoRetomada = "";
  const retomar = z.uuid().safeParse(filtros.retomar);
  if (retomar.success) {
    const { data, error } = await client.rpc("retomar_venta_suspendida", {
      p_id: retomar.data,
    });
    const r = error ? null : leerRetomada(data);
    if (!r) {
      avisoRetomada =
        error?.code === "22023"
          ? `${error.message}.`
          : "No se pudo retomar la venta suspendida.";
    } else {
      if ((r.cliente_id ?? "") !== (cliente?.id ?? ""))
        redirect(
          `/sistema/ventas/mostrador?${new URLSearchParams({
            ...(r.cliente_id ? { cliente: r.cliente_id } : {}),
            retomar: r.id,
          })}`,
        );
      idVenta = r.id;
      const cambios: string[] = [];
      for (const l of r.lineas) {
        if (l.precio === null || l.existencia <= 0) {
          cambios.push(`${l.nombre} ya no está disponible y se quitó`);
          continue;
        }
        if (l.precio !== l.precio_guardado)
          cambios.push(
            `${l.nombre}: el precio cambió de ${sol.format(l.precio_guardado)} a ${sol.format(l.precio)}`,
          );
        if (l.cantidad > l.existencia)
          cambios.push(
            `${l.nombre}: solo quedan ${l.existencia} ${l.unidad} en ${l.almacen}`,
          );
        inicial.push({
          producto_id: l.producto_id,
          nombre: l.nombre,
          unidad: l.unidad,
          almacen: l.almacen,
          existencia: l.existencia,
          precio: l.precio,
          cantidad: String(Math.min(l.cantidad, l.existencia)),
        });
      }
      avisoRetomada = cambios.length
        ? `Venta retomada. Revisa: ${cambios.join("; ")}.`
        : "Venta retomada con los precios y el stock actuales.";
    }
  }

  const lista = await client.rpc("listar_ventas_suspendidas_erp", {
    p_cliente: null,
  });
  const suspendidas = lista.error ? null : leerSuspendidas(lista.data);
  const enlace = (v: { id: string; cliente_id: string | null }) =>
    `/sistema/ventas/mostrador?${new URLSearchParams({
      ...(v.cliente_id ? { cliente: v.cliente_id } : {}),
      retomar: v.id,
    })}`;

  return (
    <>
      <Link className="underline" href="/sistema/ventas">
        Volver a ventas
      </Link>
      <h1>Venta de mostrador</h1>
      <p className="erp-muted">La venta directa conserva el precio del catálogo. Para aplicar un descuento, crea una cotización y utiliza su flujo de autorización.</p>
      <Link className="btn btn-outline" href={"/sistema/cotizaciones/nueva"+(cliente?.id?"?cliente="+encodeURIComponent(cliente.id):"")}>Cotizar con descuento</Link>
      <p>
        {cliente?.nombre ?? "Cliente de mostrador"} ·{" "}
        <Link className="underline" href="/sistema/clientes">
          Buscar cliente registrado
        </Link>
      </p>
      {filtros.aviso && avisos[filtros.aviso] && (
        <p role="status">{avisos[filtros.aviso]}</p>
      )}
      {avisoRetomada && (
        <p className="erp-notice" role="status">
          {avisoRetomada}
        </p>
      )}
      <section className="erp-panel erp-card" aria-labelledby="suspendidas">
        <h2 id="suspendidas">Ventas suspendidas</h2>
        <p className="erp-muted text-sm">
          {profile.rol === "admin"
            ? "Las de todos los vendedores."
            : "Las tuyas. Un administrador también puede retomarlas."}{" "}
          No reservan stock: al registrar se revisan el precio y la existencia.
        </p>
        {!suspendidas ? (
          <p className="erp-notice" role="alert">
            No se pudieron consultar las ventas suspendidas.
          </p>
        ) : suspendidas.length === 0 ? (
          <p>No hay ventas suspendidas.</p>
        ) : (
          <ul className="space-y-2">
            {suspendidas.map((v) => (
              <li
                key={v.id}
                className="flex flex-wrap items-center gap-2 border-b border-slate-400/30 py-2"
              >
                <span>
                  {dateTime.format(new Date(v.actualizada))} · {v.cliente} ·{" "}
                  {v.lineas} línea(s) · {sol.format(v.total)}
                  {!v.propia && ` · de ${v.creada_por}`}
                  {v.estado === "retomada" && " · retomada"}
                </span>
                {v.id !== idVenta && (
                  <Link className="btn btn-outline" href={enlace(v)}>
                    Retomar
                  </Link>
                )}
                <FormularioAnularSuspendida
                  id={v.id}
                  cliente={v.cliente_id ?? ""}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      {clienteInvalido ? (
        <p role="alert" className="erp-notice">
          Cliente no disponible.{" "}
          <Link className="underline" href="/sistema/ventas/mostrador">
            Continuar como cliente de mostrador
          </Link>
        </p>
      ) : (
        <FormularioMostrador
          key={profile.id + ":" + (cliente?.id ?? "") + ":" + idVenta}
          id={idVenta}
          cliente={cliente?.id ?? ""}
          inicial={inicial}
        />
      )}
    </>
  );
}
