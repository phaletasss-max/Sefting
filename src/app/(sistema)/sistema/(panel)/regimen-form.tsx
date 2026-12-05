import Link from "next/link";

/**
 * El régimen ya no se cambia desde el dashboard: el cambio pide fecha de inicio, motivo y
 * confirmación, y queda en el historial de Régimen tributario.
 */
export function FormularioRegimen({ actual }: { actual: string | null }) {
  return (
    <p className="text-sm">
      {actual
        ? "El cambio se registra con su fecha de inicio y motivo."
        : "Registra el régimen vigente con su fecha de inicio."}{" "}
      <Link href="/sistema/regimen" className="underline">
        Ir a Régimen tributario
      </Link>
    </p>
  );
}
