import "server-only";

import { NextResponse } from "next/server";
import { getAdminSession, type AdminSessionTimingStage, type AdminSupabaseClient } from "@/lib/supabase/admin";

export async function requireAdminApiClient(
  onTiming?: (stage: AdminSessionTimingStage, durationMs: number) => void,
): Promise<
  | { client: AdminSupabaseClient; response: null }
  | { client: null; response: NextResponse }
> {
  const session = await getAdminSession(onTiming);
  if (session.access === "admin") return { client: session.client, response: null };

  if (session.access === "unavailable") {
    return {
      client: null,
      response: NextResponse.json({ error: "Hak Admin belum dapat diverifikasi." }, { status: 503 }),
    };
  }

  return {
    client: null,
    response: NextResponse.json(
      { error: session.access === "not-admin" ? "Akun ini tidak memiliki akses Admin." : "Sesi Admin tidak aktif." },
      { status: session.access === "not-admin" ? 403 : 401 },
    ),
  };
}

export function adminApiError(error: unknown): NextResponse {
  if (error instanceof Error && "status" in error && typeof error.status === "number") {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }

  // Keep database internals out of the HTTP response.
  return NextResponse.json({ error: "Permintaan belum dapat diproses. Coba lagi sebentar." }, { status: 500 });
}
