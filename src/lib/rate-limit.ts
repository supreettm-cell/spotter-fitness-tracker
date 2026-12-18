import type { SupabaseClient } from "@supabase/supabase-js";

export async function checkRateLimit(
  db: SupabaseClient,
  key: string,
  limit: number,
  windowMs = 60_000,
): Promise<boolean> {
  try {
    const { data, error } = await db
      .from("rate_limits")
      .select("window_start, count")
      .eq("key", key)
      .maybeSingle();

    if (error) return false;

    const now = Date.now();
    const row = data as { window_start?: string; count?: number } | null;
    const windowStartMs = row?.window_start ? Date.parse(row.window_start) : 0;

    if (!row || !Number.isFinite(windowStartMs) || now - windowStartMs >= windowMs) {
      await db.from("rate_limits").upsert(
        {
          key,
          window_start: new Date(now).toISOString(),
          count: 1,
        },
        { onConflict: "key" },
      );
      return false;
    }

    const currentCount = Number(row.count ?? 0);
    if (currentCount >= limit) {
      return true;
    }

    await db
      .from("rate_limits")
      .update({ count: currentCount + 1 })
      .eq("key", key);
    return false;
  } catch {
    return false;
  }
}
