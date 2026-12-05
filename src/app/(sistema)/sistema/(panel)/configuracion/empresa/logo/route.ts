import { requireAccess } from "@/lib/sistema/auth";
import {
  olvidarLogoConfigurado,
  prepararLogo,
} from "@/lib/sistema/documentos-venta/logo";
import { normalizarLogo } from "@/lib/sistema/empresa-datos";

const volver = (req: Request, params: Record<string, string>) =>
  Response.redirect(
    new URL(
      "/sistema/configuracion/empresa?" + new URLSearchParams(params),
      req.url,
    ),
    303,
  );

/** Vista previa del logo que usan los PDF (el cargado o el de respaldo). */
export async function GET() {
  await requireAccess(true);
  olvidarLogoConfigurado();
  const png = await prepararLogo({}, false);
  if (!png) return new Response(null, { status: 404 });
  return new Response(Buffer.from(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Sube un logo nuevo. Es una ruta y no una server action porque las acciones aceptan
 * hasta 1 MB y un logo puede pesar más antes de normalizarlo.
 */
export async function POST(req: Request) {
  const { client } = await requireAccess(true);
  // Las server actions traen su propia protección CSRF; aquí se exige el mismo origen.
  const origen = req.headers.get("origin");
  if (!origen || new URL(origen).host !== new URL(req.url).host)
    return new Response(null, { status: 403 });
  const largo = Number(req.headers.get("content-length") ?? 0);
  if (largo > 5 * 1024 * 1024)
    return volver(req, { logo_error: "El logo debe pesar hasta 4 MB." });
  let archivo: FormDataEntryValue | null = null;
  try {
    archivo = (await req.formData()).get("logo");
  } catch {
    archivo = null;
  }
  if (!(archivo instanceof File) || archivo.size === 0)
    return volver(req, { logo_error: "Elige una imagen PNG, JPG o WEBP." });
  const r = await normalizarLogo(new Uint8Array(await archivo.arrayBuffer()));
  if (!r.ok) return volver(req, { logo_error: r.error });
  const { error } = await client.rpc("registrar_logo_empresa_erp", {
    p_png_base64: r.png.toString("base64"),
  });
  if (error)
    return volver(req, {
      logo_error:
        error.code === "22023" || error.code === "42501"
          ? error.message + "."
          : "No se pudo guardar el logo. Inténtalo de nuevo.",
    });
  olvidarLogoConfigurado();
  return volver(req, { logo: "ok" });
}
