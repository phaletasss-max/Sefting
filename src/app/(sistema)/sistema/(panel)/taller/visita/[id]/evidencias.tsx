import { Desplegable } from "@/components/sistema/desplegable";
import type { requireAccess } from "@/lib/sistema/auth";
import {
  etiquetaMomento,
  etiquetaVista,
  fotosFaltantes,
  momentosEvidencia,
  type MomentoEvidencia,
  type VistaEvidencia,
} from "@/lib/sistema/evidencias";
import { dateTime } from "@/lib/sistema/taller";
import { MiniaturaEvidencia } from "../../captura-fotos";
import { marcarFotoVisible } from "../../evidencias-actions";
import { AgregarFotos, AnularFoto } from "../../evidencias-formularios";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];
type Foto = {
  id: string;
  momento: MomentoEvidencia;
  tipo: VistaEvidencia;
  ruta: string;
  nota: string | null;
  visible_cliente: boolean;
  registrada: string;
  anulada: string | null;
};

/** En qué estados de la visita se agregan fotos de cada momento. */
const estadosMomento: Record<MomentoEvidencia, string[]> = {
  ingreso: [
    "ingresado",
    "cotizado",
    "aprobado",
    "en_proceso",
    "listo",
    "entregado",
  ],
  avance: ["aprobado", "en_proceso", "listo"],
  salida: ["listo", "entregado"],
};

/** Fotos de evidencia de la visita por momento, con la opción de agregar o anular. */
export async function EvidenciasVisita({
  client,
  visita,
  vehiculo,
  estado,
  rol,
}: {
  client: Client;
  visita: string;
  vehiculo: string;
  estado: string;
  rol: string;
}) {
  const { data, error } = await client
    .from("fotos_visita")
    .select("id,momento,tipo,ruta,nota,visible_cliente,registrada,anulada")
    .eq("visita_id", visita)
    .order("registrada");
  const todas = (data ?? []) as Foto[];
  const fotos = todas.filter((f) => !f.anulada);
  const anuladas = todas.length - fotos.length;
  const puedeAgregar = rol === "admin" || rol === "vendedor";
  const ingreso = fotos
    .filter((f) => f.momento === "ingreso")
    .map((f) => ({ tipo: f.tipo, ruta: f.ruta }));
  return (
    <section className="erp-panel erp-card">
      <h2>Fotos del vehículo</h2>
      {error && (
        <p className="erp-notice" role="alert">
          No se pudieron consultar las fotos.
        </p>
      )}
      {!error && !fotos.length && (
        <p className="erp-muted">Sin fotos registradas.</p>
      )}
      {momentosEvidencia.map(([momento]) => {
        const lista = fotos.filter((f) => f.momento === momento);
        const faltan =
          momento === "ingreso" ? fotosFaltantes(lista) : ([] as string[]);
        const habilitado =
          puedeAgregar && estadosMomento[momento].includes(estado);
        if (!lista.length && !habilitado) return null;
        return (
          <div key={momento} className="erp-evidencias-momento">
            <h3>{etiquetaMomento[momento]}</h3>
            {momento === "ingreso" && faltan.length > 0 && (
              <p className="erp-notice" role="status">
                Faltan fotos del ingreso:{" "}
                {faltan
                  .map((k) => etiquetaVista[k as VistaEvidencia].toLowerCase())
                  .join(", ")}
                .
              </p>
            )}
            {lista.length > 0 && (
              <div className="erp-evidencias">
                {lista.map((f) => (
                  <figure key={f.id} className="erp-evidencia">
                    <MiniaturaEvidencia
                      ruta={f.ruta}
                      alt={`${etiquetaVista[f.tipo]} (${etiquetaMomento[f.momento].toLowerCase()})`}
                    />
                    <figcaption className="text-sm">
                      <strong>{etiquetaVista[f.tipo]}</strong>
                      {f.nota && <> · {f.nota}</>}
                      <span className="erp-muted block">
                        {dateTime.format(new Date(f.registrada))}
                        {f.visible_cliente && " · visible al cliente"}
                      </span>
                    </figcaption>
                    {puedeAgregar && (
                      <form action={marcarFotoVisible}>
                        <input type="hidden" name="foto" value={f.id} />
                        <input type="hidden" name="visita" value={visita} />
                        <input
                          type="hidden"
                          name="visible"
                          value={f.visible_cliente ? "no" : "si"}
                        />
                        <button className="btn btn-outline">
                          {f.visible_cliente
                            ? "Ocultar al cliente"
                            : "Mostrar al cliente"}
                        </button>
                      </form>
                    )}
                    {rol === "admin" && (
                      <Desplegable etiqueta="Anular" etiquetaAbierta="Cancelar">
                        <AnularFoto foto={f.id} visita={visita} />
                      </Desplegable>
                    )}
                  </figure>
                ))}
              </div>
            )}
            {habilitado && (
              <Desplegable
                etiqueta={`Agregar fotos de ${etiquetaMomento[momento].toLowerCase()}`}
                etiquetaAbierta="Cerrar"
              >
                <AgregarFotos
                  visita={visita}
                  vehiculo={vehiculo}
                  momento={momento}
                  comparar={momento === "salida" ? ingreso : undefined}
                />
              </Desplegable>
            )}
          </div>
        );
      })}
      {anuladas > 0 && (
        <p className="erp-muted text-sm">
          {anuladas} {anuladas === 1 ? "foto anulada" : "fotos anuladas"} (se
          conservan en la auditoría).
        </p>
      )}
    </section>
  );
}
