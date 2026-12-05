import Link from "next/link";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { empresaErp } from "@/lib/sistema/empresa";
import {
  camposEmpresa,
  type ValoresEmpresa,
} from "@/lib/sistema/empresa-datos";
import { dateTime } from "@/lib/sistema/taller";
import { FormularioEmpresa, RetirarLogo } from "./formulario";

export default async function Empresa({
  searchParams,
}: {
  searchParams: Promise<{ logo?: string; logo_error?: string }>;
}) {
  const { client } = await requireAccess(true);
  const [d, historial, params] = await Promise.all([
    empresaErp(client),
    client
      .from("empresa_logos")
      .select("id,ancho,alto,vigente,subido,retirado,motivo_retiro")
      .order("subido", { ascending: false })
      .limit(10),
    searchParams,
  ]);
  const valores = Object.fromEntries(
    camposEmpresa.map((c) => [c, d ? String(d[c] ?? "") : ""]),
  ) as ValoresEmpresa;
  return (
    <>
      <p className="erp-label">CONFIGURACIÓN</p>
      <h1>Datos de la empresa y logo</h1>
      <Link className="underline" href="/sistema/configuracion">
        Volver a configuración
      </Link>
      <p className="erp-muted">
        Estos datos salen en todos los PDF (comprobantes, cotizaciones, actas,
        órdenes de compra, arqueos y estados de cuenta) y en la web pública.
        {d?.actualizado &&
          " Última actualización: " +
            dateTime.format(new Date(d.actualizado)) +
            "."}
      </p>
      {!d && (
        <p className="erp-notice" role="alert">
          No se encontraron los datos de la empresa. Regístralos y guarda.
        </p>
      )}
      <h2>Datos</h2>
      <FormularioEmpresa datos={valores} />

      <h2>Logo</h2>
      <section className="erp-card erp-panel">
        <div className="flex flex-wrap items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- vista privada sin optimizar */}
          <img
            src="/sistema/configuracion/empresa/logo"
            alt="Logo que usan los PDF"
            width={120}
            height={120}
            style={{ objectFit: "contain", background: "#fff" }}
          />
          <p className="erp-muted">
            {d?.logo
              ? `Logo cargado el ${dateTime.format(new Date(d.logo.subido))} · ${d.logo.ancho} × ${d.logo.alto} px.`
              : "Se usa el logo de respaldo del sistema."}
          </p>
        </div>
        {params.logo === "ok" && (
          <p role="status">
            Logo guardado. Los PDF lo usan en menos de un minuto.
          </p>
        )}
        {params.logo_error && (
          <p className="erp-notice" role="alert">
            {params.logo_error.slice(0, 200)}
          </p>
        )}
        <form
          method="post"
          encType="multipart/form-data"
          action="/sistema/configuracion/empresa/logo"
          className="erp-form"
        >
          <label>
            Nuevo logo (PNG, JPG o WEBP, hasta 4 MB; fondo blanco o
            transparente){" "}
            <input
              type="file"
              name="logo"
              accept="image/png,image/jpeg,image/webp"
              required
            />
          </label>
          <div className="flex gap-2">
            <button className="btn">Subir logo</button>
          </div>
        </form>
        {d?.logo && (
          <Desplegable etiqueta="Volver al logo de respaldo">
            <RetirarLogo />
          </Desplegable>
        )}
      </section>
      {!!historial.data?.length && (
        <>
          <h3>Historial de logos</h3>
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th scope="col">Subido</th>
                  <th scope="col">Tamaño</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {historial.data.map((l) => (
                  <tr key={l.id}>
                    <td>{dateTime.format(new Date(l.subido))}</td>
                    <td>
                      {l.ancho} × {l.alto} px
                    </td>
                    <td>
                      {l.vigente
                        ? "Vigente"
                        : `Retirado ${l.retirado ? dateTime.format(new Date(l.retirado)) : ""}: ${l.motivo_retiro ?? ""}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
