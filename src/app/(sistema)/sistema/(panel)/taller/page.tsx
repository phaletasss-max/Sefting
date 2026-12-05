import Link from "next/link";
import { Plus } from "lucide-react";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { advance, register } from "./actions";
import { VehiculoMarcaModelo } from "./vehiculo-marca-modelo";
import { CamposTecnicos } from "./datos-tecnicos";
import { AlertasVehiculos } from "./alertas-vehiculos";
import { diasAlerta, type AlertaVehiculo } from "@/lib/sistema/vencimientos";
import { PropietarioVehiculo } from "./propietario-vehiculo";
import { states, labels, dateTime } from "@/lib/sistema/taller";
import { diasTaller } from "@/lib/sistema/seguimiento-taller";

const erroresRegistro: Record<string, string> = {
  datos: "Revisa los datos del propietario y del vehículo.",
  "documento-duplicado":
    "Hay varias fichas activas para ese documento. Busca el documento y elige el propietario.",
  "cliente-inactivo": "El documento pertenece a un propietario inactivo.",
  "nombre-requerido": "Ingresa el nombre del nuevo propietario.",
};

export default async function Taller({
  searchParams,
}: {
  searchParams: Promise<{
    placa?: string;
    cliente?: string;
    error?: string;
    registro?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  const params = await searchParams;
  if (profile.rol === "mecanico") {
    const { data, error } = await client
      .from("ordenes_trabajo")
      .select("id,visita_id,placa,descripcion,finalizada")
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
            <a
              className="underline"
              href={"/sistema/documento/orden/" + order.visita_id}
            >
              Descargar orden PDF
            </a>
            {order.finalizada ? (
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
  const [vehicles, owners, board, entregadas, requestedOwner, alertas] =
    await Promise.all([
      query,
      client
        .from("clientes")
        .select("id,nombre")
        .eq("activo", true)
        .order("nombre")
        .limit(250),
      client
        .from("visitas")
        .select("id,estado,ingreso,salida,vehiculo:vehiculos(placa)", {
          count: "exact",
        })
        .is("salida", null)
        .order("ingreso", { ascending: true })
        .order("id")
        .limit(120),
      client
        .from("visitas")
        .select("id,estado,ingreso,salida,vehiculo:vehiculos(placa)", {
          count: "exact",
        })
        .eq("estado", "entregado")
        .not("salida", "is", null)
        .order("salida", { ascending: false })
        .order("id")
        .limit(20),
      owner.success
        ? client
            .from("clientes")
            .select("id,nombre,activo")
            .eq("id", owner.data)
            .maybeSingle()
        : null,
      // PT-27.5: SOAT, revisión técnica y mantenimientos de los próximos 30 días.
      client.rpc("alertas_vehiculos", { p_dias: diasAlerta }),
    ]);
  const opciones = owners.data ?? [];
  const propietario = requestedOwner?.data;
  const propietarios =
    propietario && !opciones.some((item) => item.id === propietario.id)
      ? [...opciones, propietario]
      : opciones;
  const propietariosActivos =
    propietario?.activo === false
      ? propietarios.filter((item) => item.id !== propietario.id)
      : propietarios;
  const writable = profile.rol !== "caja";
  const ahora = new Date().toISOString();
  const activos = board.data ?? [];
  const filasTablero = [...activos, ...(entregadas.data ?? [])];

  return (
    <>
      <p className="erp-label">OPERACIÓN</p>
      <h1>Taller y vehículos</h1>
      {profile.rol === "admin" && (
        <p>
          <Link className="underline" href="/sistema/taller/intervalos">
            Intervalos de mantenimiento
          </Link>
        </p>
      )}
      {(params.error || vehicles.error || board.error) && (
        <p className="erp-notice" role="alert">
          {typeof params.error === "string" &&
          Object.hasOwn(erroresRegistro, params.error)
            ? erroresRegistro[params.error]
            : "No se pudo completar la operación. Revisa los datos."}
        </p>
      )}
      <section id="vehiculos" className="erp-panel erp-card">
        <h2>Vehículos</h2>
        <form className="erp-form erp-fields" action="/sistema/taller">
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
              {propietarios.map((item) => (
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
                href={"/sistema/taller/vehiculo/" + vehicle.id}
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
        <Desplegable
          id="registro-vehiculo"
          abierto={params.registro === "1" || undefined}
          primario
          panel
          etiqueta={
            <>
              <Plus size={18} aria-hidden="true" />
              Registrar vehículo
            </>
          }
          etiquetaAbierta="Cancelar"
        >
          <h2>Registrar vehículo</h2>
          <form action={register} className="erp-form erp-fields">
            <PropietarioVehiculo
              key={propietario?.id ?? "nuevo"}
              propietarios={propietariosActivos}
              inicial={propietario?.activo ? propietario.id : ""}
            />
            <label>
              Placa
              <input name="placa" required maxLength={12} />
            </label>
            <VehiculoMarcaModelo />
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
            <CamposTecnicos />
            <button className="btn">Registrar vehículo</button>
          </form>
        </Desplegable>
      )}
      <section id="tablero" className="erp-panel erp-card">
        <h2>Tablero del taller</h2>
        <p className="erp-muted">
          Visitas abiertas, primero las más antiguas. Entregadas: últimas 20.
          Días calendario en Lima desde el ingreso; no implica cobro de cochera.
        </p>
        {board.error || entregadas.error ? (
          <p role="alert" className="erp-notice">
            Consulta incompleta del tablero. Actualiza antes de tomar
            decisiones.
          </p>
        ) : (
          <p>
            {board.count ?? "—"} abiertas · {entregadas.count ?? "—"} entregadas
            en el historial
          </p>
        )}
        {board.count !== null && board.count > activos.length && (
          <p className="erp-notice">
            Se muestran las primeras 120 visitas abiertas; el total incluye las
            restantes.
          </p>
        )}

        <div className="erp-kanban">
          {states.map((state) => (
            <section className="erp-kanban-column" key={state}>
              <h3>{labels[state]}</h3>
              <ul>
                {filasTablero
                  .filter((item) => item.estado === state)
                  .map((item) => {
                    const relation = item.vehiculo as
                      { placa: string } | { placa: string }[] | null;
                    const plate = Array.isArray(relation)
                      ? relation[0]?.placa
                      : relation?.placa;
                    const dias = diasTaller(item.ingreso, item.salida ?? ahora);
                    return (
                      <li key={item.id}>
                        <Link
                          className="underline"
                          href={"/sistema/taller/visita/" + item.id}
                        >
                          {plate ?? "Ver visita"}
                        </Link>
                        <p className="erp-muted text-xs">
                          {dateTime.format(new Date(item.ingreso))} ·{" "}
                          {dias === null
                            ? "Días no verificables"
                            : dias === 1
                              ? "1 día"
                              : dias + " días"}
                        </p>
                        {item.estado === "listo" && !item.salida && (
                          <p className="text-sm font-medium">
                            Pendiente de entrega
                          </p>
                        )}
                      </li>
                    );
                  })}
              </ul>
            </section>
          ))}
        </div>
      </section>
      <AlertasVehiculos
        alertas={(alertas.data ?? []) as AlertaVehiculo[]}
        error={!!alertas.error}
      />
    </>
  );
}
