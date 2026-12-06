import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { numeroVenta } from "@/lib/sistema/ventas";
import { FormularioCliente } from "./formulario";
import { FormularioContacto } from "./contacto";
import { etiquetaRelacion } from "@/lib/sistema/propietarios";
import { AvisoFusionado, SeccionFusion } from "./fusion-seccion";

export default async function Cliente({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ duplicado?: string | string[] }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !["admin", "vendedor", "caja"].includes(profile.rol))
    notFound();
  const [cliente, vehiculos, visitas, etiquetas, vinculos] = await Promise.all([
    client
      .from("clientes")
      .select(
        "id,nombre,documento,telefono,activo,whatsapp,correo,direccion,notas_internas,etiquetas,fusionado_en",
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
    // PT-27.4: vehículos que conduce o tuvo, además de los que hoy son suyos.
    client
      .from("propietarios_vehiculo")
      .select("id,relacion,principal,hasta,vehiculo:vehiculos(id,placa)")
      .eq("cliente_id", id.data)
      .or("principal.eq.false,hasta.not.is.null")
      .order("desde", { ascending: false })
      .limit(100),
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
  const puedeEditar = profile.rol !== "caja" && !c.fusionado_en;
  const duplicado = (await searchParams).duplicado;
  const termino = (typeof duplicado === "string" ? duplicado : "").slice(0, 80);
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
      {c.fusionado_en && (
        <AvisoFusionado client={client} conservado={c.fusionado_en} />
      )}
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
      {profile.rol === "admin" && !c.fusionado_en && (
        <SeccionFusion client={client} cliente={id.data} termino={termino} />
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
        {!!vinculos.data?.length && (
          <ul className="space-y-1 erp-muted">
            {vinculos.data.map((v) => {
              const veh = Array.isArray(v.vehiculo)
                ? v.vehiculo[0]
                : v.vehiculo;
              return (
                <li key={v.id}>
                  {v.hasta
                    ? `Fue ${v.principal ? "propietario" : v.relacion} de `
                    : `${etiquetaRelacion[v.relacion]} de `}
                  <Link
                    className="underline"
                    href={`/sistema/taller/vehiculo/${veh?.id}`}
                  >
                    {veh?.placa}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
