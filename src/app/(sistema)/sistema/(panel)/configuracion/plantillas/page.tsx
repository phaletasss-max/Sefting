import Link from "next/link";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { plantillaMensaje } from "@/lib/sistema/plantillas";
import { dateTime } from "@/lib/sistema/taller";
import { FormularioPlantilla } from "./formulario";

export default async function Plantillas() {
  const { client } = await requireAccess(true);
  const { data, error } = await client
    .from("plantillas_mensaje")
    .select("clave,nombre,cuerpo,actualizada")
    .order("orden");
  const lista = z.array(plantillaMensaje).safeParse(data);
  return (
    <>
      <p className="erp-label">CONFIGURACIÓN</p>
      <h1>Plantillas de mensaje</h1>
      <Link className="underline" href="/sistema/configuracion">
        Volver a configuración
      </Link>
      <p className="erp-muted">
        Textos que se envían al cliente por WhatsApp o correo. Variables:{" "}
        <code>{"{cliente}"}</code>, <code>{"{placa}"}</code>,{" "}
        <code>{"{enlace}"}</code> (portal de la orden) y{" "}
        <code>{"{total}"}</code>. Una variable sin dato se omite al enviar.
      </p>
      {error || !lista.success ? (
        <p className="erp-notice" role="alert">
          No se pudieron leer las plantillas. Si la migración de plantillas aún
          no se aplicó en la base, pide que se aplique.
        </p>
      ) : (
        lista.data.map((p) => (
          <section key={p.clave} className="erp-card erp-panel">
            <h2>{p.nombre}</h2>
            <p className="erp-muted">
              Última edición: {dateTime.format(new Date(p.actualizada))}
            </p>
            <FormularioPlantilla clave={p.clave} cuerpo={p.cuerpo} />
          </section>
        ))
      )}
    </>
  );
}
