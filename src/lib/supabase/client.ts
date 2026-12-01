import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseEnvironment } from "./env";

/** Create a browser client using the public, RLS-protected publishable key. */
export function createClient() {
  const { url, publishableKey } = getSupabaseEnvironment();
  return createBrowserClient(url, publishableKey);
}
