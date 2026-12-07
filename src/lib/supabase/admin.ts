import { createClient } from "@/lib/supabase/server";

export type AdminAccess = "admin" | "unauthenticated" | "not-admin" | "unavailable";
export type AdminSupabaseClient = Awaited<ReturnType<typeof createClient>>;
export type AdminSessionCheck =
  | { access: "admin"; client: AdminSupabaseClient }
  | { access: Exclude<AdminAccess, "admin">; client: null };

export type AdminSessionTimingStage = "identity" | "membership";

/** Verify identity and admin_users membership and return this request's client. */
export async function getAdminSession(
  onTiming?: (stage: AdminSessionTimingStage, durationMs: number) => void,
): Promise<AdminSessionCheck> {
  try {
    const identityStartedAt = performance.now();
    let supabase: AdminSupabaseClient;
    let claimsData: Awaited<ReturnType<AdminSupabaseClient["auth"]["getClaims"]>>["data"];
    let claimsError: Awaited<ReturnType<AdminSupabaseClient["auth"]["getClaims"]>>["error"];
    try {
      supabase = await createClient();
      const claimsResult = await supabase.auth.getClaims();
      claimsData = claimsResult.data;
      claimsError = claimsResult.error;
    } finally {
      onTiming?.("identity", performance.now() - identityStartedAt);
    }
    const userId = claimsData?.claims?.sub;

    if (claimsError || typeof userId !== "string" || userId.length === 0) {
      return { access: "unauthenticated", client: null };
    }

    const membershipStartedAt = performance.now();
    let isAdmin: boolean | null;
    let membershipError: { message: string } | null;
    try {
      const membershipResult = await supabase.rpc("is_abumma_admin");
      isAdmin = membershipResult.data;
      membershipError = membershipResult.error;
    } finally {
      onTiming?.("membership", performance.now() - membershipStartedAt);
    }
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
