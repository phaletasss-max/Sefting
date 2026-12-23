import Link from "next/link";
import type { ReactNode } from "react";

const secciones = [
  ["", "Resumen y cierre"],
  ["estados", "Estados financieros"],
  ["comparativo", "Comparativo"],
  ["balance", "Comprobación"],
  ["diario", "Diario"],
  ["mayor", "Mayor"],
  ["clasificar", "Clasificar"],
  ["asientos", "Asientos"],
  ["plan", "Plan de cuentas"],
] as const;
export type SeccionContable = (typeof secciones)[number][0];

/** Encabezado común de Contabilidad: título, periodo elegido y secciones. */
export function EncabezadoContable({
  seccion,
  titulo,
  descripcion,
  periodo,
  children,
}: {
  seccion: SeccionContable;
  titulo: string;
  descripcion: string;
  periodo?: string;
  children?: ReactNode;
}) {
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">CONTABILIDAD</p>
          <h1>{titulo}</h1>
          <p className="erp-muted">{descripcion}</p>
        </div>
        {children}
      </header>
      <nav className="erp-subnav" aria-label="Secciones de contabilidad">
        {secciones.map(([id, nombre]) => (
          <Link
            key={id}
            href={`/sistema/contabilidad${id && `/${id}`}${periodo ? `?periodo=${periodo}` : ""}`}
            aria-current={id === seccion ? "page" : undefined}
          >
            {nombre}
          </Link>
        ))}
      </nav>
    </>
  );
}

/** Mes (o rango de meses) que se consulta; viaja en la URL. */
export function FormularioPeriodo({
  periodo,
  desde,
  actual,
  children,
}: {
  periodo: string;
  /** Con «desde» se elige un rango dentro del año. */
  desde?: string;
  actual: string;
  children?: ReactNode;
}) {
  return (
    <form className="erp-form erp-inline-form erp-no-imprimir" method="get">
      {children}
      {desde && (
        <label>
          Desde{" "}
          <input
            type="month"
            name="desde"
            defaultValue={desde}
            min="2000-01"
            max={actual}
            required
          />
        </label>
      )}
      <label>
        {desde ? "Hasta" : "Mes"}{" "}
        <input
          type="month"
          name="periodo"
          defaultValue={periodo}
          min="2000-01"
          max={actual}
          required
        />
      </label>
      <button className="btn btn-outline">Ver</button>
    </form>
  );
}

export function ErrorContable({ mensaje }: { mensaje?: string }) {
  return (
    <p className="erp-notice" role="alert">
      {mensaje ??
        "No se pudo preparar la información. Revisa en Diagnóstico que las migraciones estén aplicadas."}
    </p>
  );
}

export function EstadoPeriodo({ cerrado }: { cerrado: boolean }) {
  return (
    <span className="erp-estado" data-tono={cerrado ? "ok" : "aviso"}>
      {cerrado ? "Cerrado" : "Abierto · provisional"}
    </span>
  );
}
