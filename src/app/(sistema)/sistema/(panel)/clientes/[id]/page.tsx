import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { numeroVenta } from "@/lib/sistema/ventas";
import { FormularioCliente } from "./formulario";
import { FormularioContacto } from "./contacto";

export default async function Cliente({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !["admin", "vendedor", "caja"].includes(profile.rol))
    notFound();
  const [cliente, vehiculos, visitas, etiquetas] = await Promise.all([
    client
      .from("clientes")
      .select(
        "id,nombre,documento,telefono,activo,whatsapp,correo,direccion,notas_internas,etiquetas",
      )
      .eq("id", id.data)
      .maybeSingle(),
    client
      .from("vehiculos")
      .select("id,placa,marca,modelo")
      .eq("cliente_id", id.data)
      .order("placa"),
    client.from("visitas").select("id").eq("cliente_id", id.data).limit(500),
    client.rpc("etiquetas_clientes"),
  ]);
  const idsVisitas = (visitas.data ?? []).map((v) => v.id as string);
  const filtroVentas = idsVisitas.length
    ? `cliente_mostrador_id.eq.${id.data},visita_id.in.(${idsVisitas.join(",")})`
    : `cliente_mostrador_id.eq.${id.data}`;
  const ventas = visitas.error
    ? visitas
    : await client
        .from("ventas_taller")
        .select("id,numero,placa,total,registrada,anulada")
        .or(filtroVentas)
        .order("registrada", { ascending: false })
        .limit(50);
  if (cliente.error)
    return (
      <p className="erp-notice" role="alert">
        No se pudo consultar el cliente.
      </p>
    );
  if (!cliente.data) notFound();
  const c = cliente.data;
  const puedeEditar = profile.rol !== "caja";
  return (
    <>
      <Link className="underline" href="/sistema/clientes">
        Volver a clientes
      </Link>
      <h1>{c.nombre}</h1>
      <p className="erp-muted">
        {c.documento ?? "Sin documento"} · {c.activo ? "Activo" : "Inactivo"}
      </p>
      {(c.etiquetas?.length > 0 || c.whatsapp || c.correo || c.direccion) && (
        <p className="erp-etiquetas">
          {(c.etiquetas as string[]).map((e) => (
            <Link
              key={e}
              className="erp-etiqueta"
              href={"/sistema/clientes?" + new URLSearchParams({ etiqueta: e })}
            >
              {e}
            </Link>
          ))}
          {c.whatsapp && (
            <span>
              WhatsApp{" "}
              <a
                className="underline"
                href={"https://wa.me/" + c.whatsapp}
                target="_blank"
                rel="noopener noreferrer"
              >
                +{c.whatsapp}
              </a>
            </span>
          )}
          {c.correo && <span>{c.correo}</span>}
          {c.direccion && <span>{c.direccion}</span>}
        </p>
      )}
      <Link
        className="btn btn-outline"
        href={"/sistema/clientes/" + id.data + "/estado-cuenta"}
      >
        Estado de cuenta
      </Link>
      {puedeEditar && (
        <section className="erp-panel erp-card">
          <h2>Datos del cliente</h2>
          <p className="erp-muted text-sm">
            Las ventas ya registradas conservan el nombre y el documento con que
            se emitieron.
          </p>
          <FormularioCliente
            cliente={c}
            puedeDesactivar={profile.rol === "admin"}
          />
        </section>
      )}
      {puedeEditar && (
        <section className="erp-panel erp-card">
          <h2>Contacto y etiquetas</h2>
          <FormularioContacto
            cliente={c}
            enUso={(etiquetas.data ?? []).map(
              (e: { etiqueta: string }) => e.etiqueta,
            )}
          />
        </section>
      )}
      {!puedeEditar && c.notas_internas && (
        <p className="erp-muted">Notas internas: {c.notas_internas}</p>
      )}
      <section className="erp-panel erp-card">
        <h2>Historial de compras</h2>
        {ventas.error ? (
          <p role="alert">No se pudo consultar el historial.</p>
        ) : ventas.data?.length ? (
          <ul className="space-y-2">
            {ventas.data.map((v) => (
              <li key={v.id}>
                <Link
                  className="underline font-semibold"
                  href={`/sistema/ventas/${v.id}`}
                >
                  {numeroVenta(v.numero)}
                </Link>{" "}
                · {dateTime.format(new Date(v.registrada))} ·{" "}
                {v.placa ?? "Mostrador"} · {sol.format(v.total)}
                {v.anulada && " · Anulada"}
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin ventas registradas.</p>
        )}
      </section>
      <section className="erp-panel erp-card">
        <h2>Vehículos</h2>
        {vehiculos.error ? (
          <p role="alert">No se pudieron consultar los vehículos.</p>
        ) : vehiculos.data.length ? (
          <ul className="space-y-2">
            {vehiculos.data.map((v) => (
              <li key={v.id}>
                <Link
                  className="underline font-semibold"
                  href={`/sistema/taller/vehiculo/${v.id}`}
                >
                  {v.placa}
                </Link>{" "}
                · {v.marca} {v.modelo}
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin vehículos registrados.</p>
        )}
      </section>
    </>
  );
}
