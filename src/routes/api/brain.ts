import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getTextSupabaseClient } from "@/lib/text-supabase.server";
import { DEMO_SENDER_HASH, processSpotterTurn } from "@/lib/text-turns";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string, now = Date.now()): boolean {
  const recent = (ipHits.get(ip) ?? []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    ipHits.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  return false;
}

function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return (forwarded.split(",")[0] ?? "").trim() || "unknown";
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function handleBrainPost(
  { request }: { request: Request },
  db?: SupabaseClient,
): Promise<Response> {
  if (isRateLimited(getClientIp(request))) {
    return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return Response.json({ error: "Request body must be a JSON object" }, { status: 400 });
  }

  const { text } = rawBody as { text?: unknown };
  if (typeof text !== "string" || !text.trim()) {
    return Response.json({ error: "Missing text" }, { status: 400 });
  }

  const client = db ?? getTextSupabaseClient();
  const result = await processSpotterTurn({
    senderHash: DEMO_SENDER_HASH,
    text,
    db: client,
  });

  return Response.json(result, { status: 200 });
}

export const Route = createFileRoute("/api/brain")({
  server: {
    handlers: {
      POST: ({ request }) => handleBrainPost({ request }),
    },
  },
});
