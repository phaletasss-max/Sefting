import Link from "next/link";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { advance, register } from "./actions";
import { states, labels } from "@/lib/sistema/taller";

export default async function Taller({
  searchParams,
}: {
  searchParams: Promise<{
    placa?: string;
    cliente?: string;
    error?: string;
    registro?: string;
    cotizar?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  const params = await searchParams;
  if (profile.rol === "mecanico") {
    const { data, error } = await client
      .from("ordenes_trabajo")
      .select(
        "id,visita_id,placa,descripcion,finalizada,iniciada_en,cancelada_en",
      )
      .order("creada", { ascending: false })
      .limit(60);
    return (
      <>
        <h1>Mis órdenes de trabajo</h1>
        {(params.error || error) && (
          <p role="alert" className="erp-notice">
            No se pudo completar la operación.
          </p>
        )}
        {!data?.length && <p>No tienes órdenes asignadas.</p>}
        {(data ?? []).map((order) => (
          <article className="erp-panel erp-card" key={order.id}>
            <h2>{order.placa}</h2>
            <p>{order.descripcion}</p>
            <Link
              className="underline mr-3"
              href={"/sistema/taller/orden/" + order.id}
            >
              Detalle técnico y materiales
            </Link>
            <a
              className="underline"
              href={"/sistema/documento/orden/" + order.visita_id}
            >
              Descargar orden PDF
            </a>
            {order.cancelada_en ? (
              <p>Orden cancelada.</p>
            ) : !order.iniciada_en ? (
              <p>
                <Link
                  className="btn"
                  href={"/sistema/taller/orden/" + order.id}
                >
                  Iniciar trabajo
                </Link>
              </p>
            ) : order.finalizada ? (
              <p>Trabajo finalizado</p>
            ) : (
              <form action={advance} className="mt-3">
                <input type="hidden" name="id" value={order.visita_id} />
                <input type="hidden" name="estado" value="listo" />
                <button className="btn">Marcar listo</button>
              </form>
            )}
          </article>
        ))}
      </>
    );
  }
  const owner = z.uuid().safeParse(params.cliente);
  const plate = z
    .string()
    .trim()
    .toUpperCase()
    .transform((s) => s.replace(/[- ]/g, ""))
    .pipe(z.string().regex(/^[A-Z0-9]{1,10}$/))
    .safeParse(params.placa);
  let query = client
    .from("vehiculos")
    .select("id,placa,marca,modelo,cliente:clientes(id,nombre)")
    .order("placa")
    .limit(30);
  if (owner.success) query = query.eq("cliente_id", owner.data);
  if (plate.success) query = query.ilike("placa", plate.data + "%");
  const [vehicles, owners, board] = await Promise.all([
    query,
    client
      .from("clientes")
      .select("id,nombre")
      .eq("activo", true)
      .order("nombre")
      .limit(250),
    client
      .from("visitas")
      .select("id,estado,vehiculo:vehiculos(placa)")
      .order("ingreso", { ascending: false })
      .limit(120),
  ]);
  const writable = profile.rol !== "caja";
  const quoting = writable && params.cotizar === "1";
  return (
    <>
      <p className="erp-label">OPERACIÓN</p>
      <h1>Taller y vehículos</h1>
      {(params.error || vehicles.error || board.error) && (
        <p className="erp-notice" role="alert">
          No se pudo completar la operación. Revisa los datos.
        </p>
      )}
      <section id="vehiculos" className="erp-panel erp-card">
        <h2>Vehículos</h2>
        {quoting && (
          <p className="erp-muted">
            Selecciona el vehículo para iniciar su cotización.
          </p>
        )}
        <form className="erp-form erp-fields" action="/sistema/taller">
          {quoting && <input type="hidden" name="cotizar" value="1" />}
          <label>
            Placa
            <input name="placa" maxLength={12} defaultValue={params.placa} />
          </label>
          <label>
            Propietario
            <select
              name="cliente"
              defaultValue={owner.success ? owner.data : ""}
            >
              <option value="">Todos</option>
              {owners.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.nombre}
                </option>
              ))}
            </select>
          </label>
          <button className="btn">Buscar</button>
        </form>
        <ul className="mt-4 space-y-2">
          {vehicles.data?.map((vehicle) => (
            <li key={vehicle.id}>
              <Link
                className="underline"
                href={
                  "/sistema/taller/vehiculo/" +
                  vehicle.id +
                  (quoting ? "?cotizar=1#registrar-ingreso" : "")
                }
              >
                {vehicle.placa} · {vehicle.marca} {vehicle.modelo}
              </Link>
            </li>
          ))}
        </ul>
        {!vehicles.data?.length && (
          <p className="mt-3">Sin vehículos para esta búsqueda.</p>
        )}
      </section>
      {writable && (
        <details
          className="erp-panel erp-card"
          id="registro-vehiculo"
          open={
            params.registro === "1" ||
            (quoting && !vehicles.data?.length) ||
            undefined
          }
        >
          <summary>Registrar vehículo</summary>
          <form action={register} className="erp-form erp-fields">
            {quoting && <input type="hidden" name="cotizar" value="1" />}
            <label>
              Propietario existente
              <select name="cliente_id">
                <option value="">Crear propietario nuevo</option>
                {owners.data?.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nombre del propietario nuevo
              <input name="nombre" maxLength={120} />
            </label>
            <label>
              DNI o RUC
              <input name="documento" maxLength={25} />
            </label>
            <label>
              Teléfono
              <input name="telefono" type="tel" maxLength={25} />
            </label>
            <label>
              Placa
              <input name="placa" required maxLength={12} />
            </label>
            <label>
              Marca
              <input name="marca" required maxLength={80} />
            </label>
            <label>
              Modelo
              <input name="modelo" required maxLength={80} />
            </label>
            <label>
              Kilometraje
              <input name="kilometraje" type="number" min={0} required />
            </label>
            <label>
              Año
              <input type="number" name="anio" min={1900} max={2100} />
            </label>
            <label>
              Color
              <input name="color" maxLength={40} />
            </label>
            <label>
              VIN
              <input name="vin" maxLength={40} />
            </label>
            <button className="btn">Registrar vehículo</button>
          </form>
        </details>
      )}
      <section id="tablero" className="erp-panel erp-card">
        <h2>Tablero del taller</h2>
        <div className="erp-kanban">
          {states.map((state) => (
            <section className="erp-kanban-column" key={state}>
              <h3>{labels[state]}</h3>
              <ul>
                {(board.data ?? [])
                  .filter((item) => item.estado === state)
                  .map((item) => {
                    const relation = item.vehiculo as
                      { placa: string } | { placa: string }[] | null;
                    const plate = Array.isArray(relation)
                      ? relation[0]?.placa
                      : relation?.placa;
                    return (
                      <li key={item.id}>
                        <Link
                          className="underline"
                          href={"/sistema/taller/visita/" + item.id}
                        >
                          {plate ?? "Ver visita"}
                        </Link>
                      </li>
                    );
                  })}
              </ul>
            </section>
          ))}
        </div>
      </section>
    </>
  );
}
