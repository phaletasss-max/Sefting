import type { Metadata } from "next";
import { getCompany } from "@/lib/db/public";

export const metadata: Metadata = {
  title: "Privacidad",
  description: "Tratamiento de datos en el formulario de citas de Sefting.",
};

export default async function Privacy() {
  const site = await getCompany();
  return (
    <section className="site-shell site-section max-w-prose space-y-4">
      <h1 className="site-title">Privacidad</h1>
      <p>
        {site.name} usa los datos del formulario para gestionar tu solicitud de
        cita. Al continuar, WhatsApp abrirá el mensaje para que lo envíes al
        taller.
      </p>
      <p>
        Si está habilitado el registro de citas, la solicitud se guarda para
        facilitar su seguimiento.
      </p>
      <p>
        Para consultas sobre tus datos personales, escribe a{" "}
        <a className="underline" href={`mailto:${site.email}`}>
          {site.email}
        </a>
        .
      </p>
    </section>
  );
}
