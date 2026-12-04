import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { rolesRegistrarVenta } from "@/lib/sistema/ventas";
import { FormularioMostrador } from "./formulario";

export default async function Mostrador({
  searchParams,
}: {
  searchParams: Promise<{ cliente?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!rolesRegistrarVenta.includes(profile.rol)) notFound();
  const filtros = await searchParams;
  const id = z.uuid().safeParse(filtros.cliente);
  const resultado = id.success
    ? await client
        .from("clientes")
        .select("id,nombre")
        .eq("id", id.data)
        .eq("activo", true)
        .maybeSingle()
    : null;
  const cliente = resultado?.data;
  const clienteInvalido = filtros.cliente !== undefined && !cliente;

  return (
    <>
      <Link className="underline" href="/sistema/ventas">
        Volver a ventas
      </Link>
      <h1>Venta de mostrador</h1>
      <p>
        {cliente?.nombre ?? "Cliente de mostrador"} ·{" "}
        <Link className="underline" href="/sistema/clientes">
          Buscar cliente registrado
        </Link>
      </p>
      {clienteInvalido ? (
        <p role="alert" className="erp-notice">
          Cliente no disponible.{" "}
          <Link className="underline" href="/sistema/ventas/mostrador">
            Continuar como cliente de mostrador
          </Link>
        </p>
      ) : (
        <FormularioMostrador
          key={profile.id + ":" + (cliente?.id ?? "")}
          id={randomUUID()}
          cliente={cliente?.id ?? ""}
          operador={profile.id}
        />
      )}
    </>
  );
}
