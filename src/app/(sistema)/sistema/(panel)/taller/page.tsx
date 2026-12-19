import Link from "next/link";
import { Plus } from "lucide-react";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { register } from "./actions";
import { VehiculoMarcaModelo } from "./vehiculo-marca-modelo";
import { CamposTecnicos } from "./datos-tecnicos";
import { AlertasVehiculos } from "./alertas-vehiculos";
import { diasAlerta, type AlertaVehiculo } from "@/lib/sistema/vencimientos";
import { PropietarioVehiculo } from "./propietario-vehiculo";
import { MisOrdenes } from "./orden/mis-ordenes";
import { TableroTaller } from "./orden/tablero";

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
    bahia?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  const params = await searchParams;
  if (profile.rol === "mecanico")
    return (
      <MisOrdenes client={client} profile={profile} error={!!params.error} />
    );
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
  const [vehicles, owners, requestedOwner, alertas] = await Promise.all([
    query,
    client
      .from("clientes")
      .select("id,nombre")
      .eq("activo", true)
      .order("nombre")
      .limit(250),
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

  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">OPERACIÓN</p>
          <h1>Taller y vehículos</h1>
        </div>
        <nav className="erp-barra" aria-label="Opciones del taller">
          {profile.rol === "admin" && (
            <Link className="btn btn-outline" href="/sistema/taller/intervalos">
              Intervalos de mantenimiento
            </Link>
          )}
          {writable && (
            <Link
              className="btn"
              href="/sistema/taller?registro=1#registro-vehiculo"
            >
              <Plus size={16} aria-hidden="true" /> Registrar vehículo
            </Link>
          )}
        </nav>
      </header>
      {(params.error || vehicles.error) && (
        <p className="erp-notice" role="alert">
          {typeof params.error === "string" &&
          Object.hasOwn(erroresRegistro, params.error)
            ? erroresRegistro[params.error]
            : "No se pudo completar la operación. Revisa los datos."}
        </p>
      )}
      <TableroTaller
        client={client}
        bahia={params.bahia}
        admin={profile.rol === "admin"}
      />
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
        {!!vehicles.data?.length && (
          <div className="erp-table-wrap mt-4">
            <table className="erp-table">
              <thead>
                <tr>
                  <th scope="col">Placa</th>
                  <th scope="col">Marca</th>
                  <th scope="col">Modelo</th>
                </tr>
              </thead>
              <tbody>
                {vehicles.data.map((vehicle) => (
                  <tr key={vehicle.id}>
                    <th scope="row">
                      <Link
                        className="underline erp-placa"
                        href={"/sistema/taller/vehiculo/" + vehicle.id}
                      >
                        {vehicle.placa}
                      </Link>
                    </th>
                    <td>{vehicle.marca}</td>
                    <td>{vehicle.modelo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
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
      <AlertasVehiculos
        alertas={(alertas.data ?? []) as AlertaVehiculo[]}
        error={!!alertas.error}
        avisos={["admin", "vendedor"].includes(profile.rol)}
      />
    </>
  );
}
