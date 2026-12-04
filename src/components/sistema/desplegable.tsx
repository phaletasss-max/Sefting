import type { ReactNode } from "react";

/**
 * Botón que muestra u oculta un formulario sin JavaScript (details/summary).
 * Cerrado dice «etiqueta»; abierto, «etiquetaAbierta», para que siempre se vea cómo cerrarlo.
 * Con «panel», el formulario aparece dentro de una tarjeta debajo del botón.
 */
export function Desplegable({
  etiqueta,
  etiquetaAbierta = "Cerrar",
  primario = false,
  panel = false,
  abierto,
  id,
  className,
  children,
}: {
  etiqueta: ReactNode;
  etiquetaAbierta?: ReactNode;
  primario?: boolean;
  panel?: boolean;
  abierto?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const clases = [
    "erp-desplegable",
    panel && "erp-desplegable-panel",
    className,
  ].filter(Boolean);
  return (
    <details className={clases.join(" ")} open={abierto} id={id}>
      <summary className={primario ? "btn" : "btn btn-outline"}>
        <Etiquetas cerrado={etiqueta} abierto={etiquetaAbierta} />
      </summary>
      <div className="erp-desplegable-cuerpo">{children}</div>
    </details>
  );
}

/**
 * Fila de un listado con su botón «Editar» a la derecha; el formulario se abre debajo de la fila.
 * Toda la fila responde al clic, y el botón deja claro que ahí se edita.
 */
export function FilaEditable({
  datos,
  etiqueta = "Editar",
  etiquetaAbierta = "Cerrar",
  children,
}: {
  datos: ReactNode;
  etiqueta?: ReactNode;
  etiquetaAbierta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className="erp-desplegable erp-fila-editable">
      <summary>
        <span className="erp-fila-datos">{datos}</span>
        <span className="btn btn-outline erp-fila-boton">
          <Etiquetas cerrado={etiqueta} abierto={etiquetaAbierta} />
        </span>
      </summary>
      <div className="erp-desplegable-cuerpo">{children}</div>
    </details>
  );
}

function Etiquetas({
  cerrado,
  abierto,
}: {
  cerrado: ReactNode;
  abierto: ReactNode;
}) {
  return (
    <>
      <span className="erp-desplegable-cerrado">{cerrado}</span>
      <span className="erp-desplegable-abierto">{abierto}</span>
    </>
  );
}
