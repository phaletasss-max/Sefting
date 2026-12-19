import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { siteSurface, surfaceRoute } from "@/lib/sistema/surface";

export async function proxy(req: NextRequest) {
  const mode = siteSurface(process.env.SEFTING_MODO_SITIO);
  const path = req.nextUrl.pathname;
  const route = surfaceRoute(mode, path);
  const headers = { "X-Robots-Tag": "noindex, nofollow" };
  if (route === "not-found")
    return new NextResponse(null, { status: 404, headers });
  if (route === "robots")
    return new NextResponse("User-agent: *\nDisallow: /\n", {
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
    });
  if (route === "registro")
    return NextResponse.redirect(new URL("/sistema/registro" + path, req.url), {
      status: 307,
      headers: {
        ...headers,
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  if (route === "panel")
    return NextResponse.redirect(new URL("/sistema", req.url), {
      status: 307,
      headers,
    });
  if (
    mode === "landing" &&
    (path.startsWith("/c/") || path.startsWith("/o/"))
  ) {
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("X-Frame-Options", "DENY");
    return response;
  }
  if (
    mode === "landing" ||
    !(path === "/sistema" || path.startsWith("/sistema/"))
  )
    return NextResponse.next();
  // La ruta pedida, para que requireAccess limite por rol (PT-31.1). Se pisa lo que mande el cliente.
  req.headers.set("x-sefting-ruta", path);
  let response = NextResponse.next({ request: req });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;
  const client = createServerClient(url, key, {
    cookieOptions: {
      name: "sefting-sistema",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll(items) {
        for (const item of items) req.cookies.set(item.name, item.value);
        response = NextResponse.next({ request: req });
        for (const item of items)
          response.cookies.set(item.name, item.value, {
            ...item.options,
            httpOnly: true,
          });
      },
    },
  });
  if (
    req.cookies.getAll().some((item) => item.name.startsWith("sefting-sistema"))
  )
    await client.auth.getUser();
  return response;
}
export const config = { matcher: ["/((?!_next/).*)"] };
