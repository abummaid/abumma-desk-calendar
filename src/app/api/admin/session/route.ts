import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { email?: unknown; password?: unknown }
    | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!email || email.length > 320 || !password || password.length > 1024) {
    return NextResponse.json({ error: "Masukkan email dan password yang valid." }, { status: 400 });
  }

  const supabase = await createClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });

  if (signInError) {
    await supabase.auth.signOut({ scope: "local" });
    return NextResponse.json({ error: "Email atau password tidak cocok." }, { status: 401 });
  }

  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (claimsError || typeof userId !== "string" || userId.length === 0) {
    await supabase.auth.signOut({ scope: "local" });
    return NextResponse.json({ error: "Sesi tidak dapat diverifikasi. Silakan coba lagi." }, { status: 401 });
  }

  const { data: isAdmin, error: membershipError } = await supabase.rpc("is_abumma_admin");
  if (membershipError) {
    await supabase.auth.signOut({ scope: "local" });
    return NextResponse.json({ error: "Hak admin belum dapat diverifikasi." }, { status: 503 });
  }
  if (isAdmin !== true) {
    await supabase.auth.signOut({ scope: "local" });
    return NextResponse.json(
      { error: "Akun ini belum diberi akses Admin. Hubungi pemilik project." },
      { status: 403 },
    );
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  return NextResponse.json({ ok: true });
}
