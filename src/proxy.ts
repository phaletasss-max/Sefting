import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(req: NextRequest) {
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
export const config = { matcher: ["/sistema/:path*"] };
