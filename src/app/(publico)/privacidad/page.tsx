import type { Metadata } from "next";
import { site } from "@/content/site";

export const metadata: Metadata = {
  title: "Privacidad",
  description: "Información sobre los datos del formulario de cita.",
  alternates: { canonical: "/privacidad" },
};
export default function Privacy() {
  return (
    <section className="mx-auto max-w-3xl space-y-4 px-4 py-12 md:px-8">
      <h1 className="text-4xl font-black">Privacidad</h1>
      <p>
        {site.name} usa los datos del formulario para gestionar tu solicitud de
        cita. Al continuar, se abrirá WhatsApp con el mensaje preparado para que
        lo envíes al taller.
      </p>
      <p>
        Con el almacenamiento habilitado, el sitio guarda la solicitud para que
        el taller pueda hacerle seguimiento.
      </p>
      <p>
        Información de contacto para consultas sobre tus datos personales y
        revisión de la política bajo la Ley N.º 29733 pendientes.
      </p>
    </section>
  );
}
