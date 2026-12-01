import { createClient } from "@/lib/supabase/server";

export type AdminAccess = "admin" | "unauthenticated" | "not-admin" | "unavailable";
export type AdminSupabaseClient = Awaited<ReturnType<typeof createClient>>;
export type AdminSessionCheck =
  | { access: "admin"; client: AdminSupabaseClient }
  | { access: Exclude<AdminAccess, "admin">; client: null };

/** Verify identity and admin_users membership and return this request's client. */
export async function getAdminSession(): Promise<AdminSessionCheck> {
  try {
    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const userId = claimsData?.claims?.sub;

    if (claimsError || typeof userId !== "string" || userId.length === 0) {
      return { access: "unauthenticated", client: null };
    }

    const { data: isAdmin, error: membershipError } = await supabase.rpc("is_abumma_admin");
    if (membershipError) return { access: "unavailable", client: null };
    return isAdmin === true
      ? { access: "admin", client: supabase }
      : { access: "not-admin", client: null };
  } catch {
    return { access: "unavailable", client: null };
  }
}

/** Verify the Supabase identity, then verify its trusted admin_users membership. */
export async function getAdminAccess(): Promise<AdminAccess> {
  return (await getAdminSession()).access;
}
