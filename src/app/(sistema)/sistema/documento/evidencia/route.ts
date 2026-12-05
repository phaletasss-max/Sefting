import { requireAccess } from "@/lib/sistema/auth";
import { rutaFirmaValida, rutaFotoValida } from "@/lib/sistema/evidencias";

/**
 * Entrega una foto o firma del bucket privado «evidencias» a un usuario con sesión. La descarga
 * se hace con el cliente del usuario, así que las políticas de Storage deciden quién la ve; la
 * imagen nunca tiene una dirección pública y no se guarda en caché.
 */
export async function GET(request: Request) {
  const ruta = new URL(request.url).searchParams.get("ruta") ?? "";
  const foto = rutaFotoValida.test(ruta);
  if (!foto && !rutaFirmaValida.test(ruta))
    return new Response(null, { status: 404 });
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") return new Response(null, { status: 404 });
  const { data, error } = await client.storage
    .from("evidencias")
    .download(ruta);
  if (error || !data) return new Response(null, { status: 404 });
  return new Response(data, {
    headers: {
      "Content-Type": foto ? "image/jpeg" : "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
