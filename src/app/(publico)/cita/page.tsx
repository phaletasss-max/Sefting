import Link from "next/link";
import type { Metadata } from "next";
import { AppointmentForm } from "@/components/formulario-cita";
import { services, site } from "@/content/site";
import { todayInPeru } from "@/lib/cita";

export const metadata: Metadata = {
  title: "Agendar cita",
  description: "Solicita una cita para tu vehículo por WhatsApp.",
  alternates: { canonical: "/cita" },
};

export default async function Appointment({
  searchParams,
}: {
  searchParams: Promise<{ servicio?: string }>;
}) {
  const { servicio } = await searchParams;
  const selected = services.find((item) => item.slug === servicio)?.slug ?? "";
  return (
    <section className="mx-auto max-w-7xl px-4 py-12 md:px-8">
      <h1 className="mb-4 text-4xl font-black md:text-6xl">Agendar cita</h1>
      <p className="mb-3">
        Envía tu solicitud por WhatsApp para coordinar la cita con el taller.
      </p>
      {!site.whatsapp && (
        <p className="mb-3 text-acento">WhatsApp pendiente de confirmación.</p>
      )}
      <p className="mb-6 text-sm">
        <Link className="underline" href="/privacidad">
          Cómo usamos tus datos
        </Link>
      </p>
      <AppointmentForm service={selected} today={todayInPeru()} />
    </section>
  );
}
