import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let _textSupabase: SupabaseClient | undefined;

/**
 * Server-only Supabase client for the separate texting database.
 * Uses TEXT_SUPABASE_URL and TEXT_SUPABASE_SERVICE_ROLE_KEY.
 */
export function getTextSupabaseClient(): SupabaseClient {
  if (_textSupabase) {
    return _textSupabase;
  }

  const url = process.env["TEXT_SUPABASE_URL"]?.trim();
  const serviceRoleKey = process.env["TEXT_SUPABASE_SERVICE_ROLE_KEY"]?.trim();

  if (!url || !serviceRoleKey) {
    const missing = [
      ...(!url ? ["TEXT_SUPABASE_URL"] : []),
      ...(!serviceRoleKey ? ["TEXT_SUPABASE_SERVICE_ROLE_KEY"] : []),
    ];
    throw new Error(`Missing texting Supabase env var(s): ${missing.join(", ")}`);
  }

  _textSupabase = createClient(url, serviceRoleKey, {
    auth: {
      storage: undefined,
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return _textSupabase;
}
