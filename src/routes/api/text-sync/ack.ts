import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkRateLimit } from "@/lib/rate-limit";
import { getTextSupabaseClient } from "@/lib/text-supabase.server";
import { logTextDbError } from "@/lib/text-turns";

const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60_000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function isRateLimited(request: Request): boolean {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("cf-connecting-ip") ||
    "unknown";
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || entry.resetAt <= now) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  if (entry.count >= RATE_LIMIT_MAX) {
    return true;
  }
  entry.count += 1;
  return false;
}

export async function handleTextSyncAckPost(
  request: Request,
  db?: SupabaseClient,
): Promise<Response> {
  if (isRateLimited(request)) {
    return Response.json({ error: "Too many requests" }, { status: 429 });
  }
  let body: { code?: unknown; ids?: unknown };
  try {
    body = (await request.json()) as { code?: unknown; ids?: unknown };
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  if (!code || !/^[A-Z2-9]{6}$/.test(code)) {
    return Response.json({ error: "Unknown link code" }, { status: 404 });
  }

  const ids = Array.isArray(body.ids)
    ? body.ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];

  if (ids.length === 0) {
    return Response.json({ ok: true, synced: 0 }, { status: 200 });
  }

  const client = db ?? getTextSupabaseClient();
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown";
  if (await checkRateLimit(client, `ack:${ip}`, 20)) {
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
  if (!phoneHash) {
    return Response.json({ error: "Unknown link code" }, { status: 404 });
  }

  const { error: updateErr } = await client
    .from("chat_turns")
    .update({ synced_at: new Date().toISOString() })
    .eq("sender_hash", phoneHash)
    .in("id", ids);

  if (updateErr) {
    logTextDbError("chat_turns.ack", updateErr);
    return Response.json(
      {
        error: "Failed to acknowledge turns",
        code: (updateErr as { code?: string }).code ?? null,
      },
      { status: 500 },
    );
  }

  return Response.json({ ok: true, synced: ids.length }, { status: 200 });
}

export const Route = createFileRoute("/api/text-sync/ack")({
  server: {
    handlers: {
      POST: ({ request }) => handleTextSyncAckPost(request),
    },
  },
});
