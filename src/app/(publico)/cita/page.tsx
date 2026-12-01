import Link from "next/link";
import type { Metadata } from "next";
import { AppointmentForm } from "@/components/formulario-cita";
import { services } from "@/content/site";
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
    <section className="site-shell site-section">
      <h1 className="site-title mb-4">Agendar cita</h1>
      <p className="mb-3">
        Envía tu solicitud por WhatsApp para coordinar la cita con el taller.
      </p>

      <p className="mb-6 text-sm">
        <Link className="underline" href="/privacidad">
          Cómo usamos tus datos
        </Link>
      </p>
      <AppointmentForm service={selected} today={todayInPeru()} />
    </section>
  );
}
