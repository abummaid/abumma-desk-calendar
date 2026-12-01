import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnvironmentIfConfigured } from "@/lib/supabase/env";

export async function proxy(request: NextRequest) {
  // Phase 1 keeps the current SQLite site working until the local environment
  // is configured. The client factories show a clear error if used too early.
  const environment = getSupabaseEnvironmentIfConfigured();
  if (!environment) return NextResponse.next({ request });

  let response = NextResponse.next({ request });

  const supabase = createServerClient(environment.url, environment.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, cacheHeaders) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(cacheHeaders).forEach(([name, value]) => response.headers.set(name, value));
      },
    },
  });

  // Refresh and verify Supabase Auth cookies only. Authorization for Admin and
  // data changes will be checked separately by the server and database RLS.
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
