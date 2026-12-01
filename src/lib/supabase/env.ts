export type SupabasePublicEnvironment = {
  url: string;
  publishableKey: string;
};

const urlVariable = "NEXT_PUBLIC_SUPABASE_URL";
const keyVariable = "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY";

/**
 * Return null only when neither Supabase variable has been configured yet.
 * This lets the existing SQLite-backed site keep running during Phase 1.
 */
export function getSupabaseEnvironmentIfConfigured(): SupabasePublicEnvironment | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url && !publishableKey) return null;

  const missing = [
    !url && urlVariable,
    !publishableKey && keyVariable,
  ].filter(Boolean);

  if (missing.length > 0) {
    throw new Error(`Supabase environment configuration is incomplete. Set: ${missing.join(", ")}.`);
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url!);
  } catch {
    throw new Error(`${urlVariable} must be a valid HTTP or HTTPS URL.`);
  }

  if (!["http:", "https:"].includes(parsedUrl.protocol) || !parsedUrl.hostname) {
    throw new Error(`${urlVariable} must be a valid HTTP or HTTPS URL.`);
  }

  return { url: parsedUrl.origin, publishableKey: publishableKey! };
}

export function getSupabaseEnvironment(): SupabasePublicEnvironment {
  const environment = getSupabaseEnvironmentIfConfigured();

  if (!environment) {
    throw new Error(`Supabase is not configured. Set ${urlVariable} and ${keyVariable}.`);
  }

  return environment;
}
