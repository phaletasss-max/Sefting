"use client";

export function Imprimir() {
  return (
    <button
      type="button"
      className="btn btn-outline erp-no-imprimir"
      onClick={() => window.print()}
    >
      Imprimir o guardar PDF
    </button>
  );
}
