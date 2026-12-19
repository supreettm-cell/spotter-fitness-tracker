import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkRateLimit } from "@/lib/rate-limit";
import { getTextSupabaseClient } from "@/lib/text-supabase.server";
import { DEMO_SENDER_HASH, logTextDbError } from "@/lib/text-turns";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;
const ipRequests = new Map<string, number[]>();

export function resetTextSyncRateLimit(): void {
  ipRequests.clear();
}

function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function isRateLimited(ip: string, now = Date.now()): boolean {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (ipRequests.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX) {
    ipRequests.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipRequests.set(ip, recent);
  return false;
}

export async function handleTextSyncGet(
  request: Request,
  db?: SupabaseClient,
): Promise<Response> {
  if (isRateLimited(getClientIp(request))) {
    return Response.json({ error: "Too many requests" }, { status: 429 });
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code")?.trim().toUpperCase();
  if (!code || !/^[A-Z2-9]{6}$/.test(code)) {
    return Response.json({ error: "Unknown link code" }, { status: 404 });
  }

  const client = db ?? getTextSupabaseClient();
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown";
  if (await checkRateLimit(client, `sync:${ip}`, 20)) {
    return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
  }
  const { data: user, error: userErr } = await client
    .from("text_users")
    .select("phone_hash")
    .eq("link_code", code)
    .maybeSingle();

  if (userErr) {
    logTextDbError("text_users.select_by_code", userErr);
    return Response.json({ error: "Failed to look up link code" }, { status: 500 });
  }

  const phoneHash = (user as { phone_hash?: string } | null)?.phone_hash;
  if (!phoneHash || phoneHash === DEMO_SENDER_HASH) {
    return Response.json({ error: "Unknown link code" }, { status: 404 });
  }

  const { data: turns, error: turnsErr } = await client
    .from("chat_turns")
    .select("id, parsed, created_at")
    .eq("sender_hash", phoneHash)
    .eq("direction", "in")
    .is("synced_at", null)
    .order("created_at", { ascending: true });

  if (turnsErr) {
    logTextDbError("chat_turns.select_unsynced", turnsErr);
    return Response.json({ error: "Failed to load unsynced turns" }, { status: 500 });
  }

  const mapped = (turns ?? [])
    .map((row) => {
      const parsed = row.parsed as { kind?: unknown; voided?: unknown } | null;
      const kind = parsed && typeof parsed === "object" ? String(parsed.kind ?? "") : "";
      if (kind !== "workout" && kind !== "food" && kind !== "goal") {
        return null;
      }
      return {
        id: row.id,
        kind,
        parsed: row.parsed,
        created_at: row.created_at,
        voided: parsed?.voided === true,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const items = mapped.filter((item) => !item.voided).map(({ voided: _v, ...rest }) => rest);
  const voided = mapped.filter((item) => item.voided).map(({ voided: _v, ...rest }) => rest);

  return Response.json({ items, voided }, { status: 200 });
}

export const Route = createFileRoute("/api/text-sync")({
  server: {
    handlers: {
      GET: ({ request }) => handleTextSyncGet(request),
    },
  },
});
