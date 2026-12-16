import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getTextSupabaseClient } from "@/lib/text-supabase.server";
import { logTextDbError } from "@/lib/text-turns";

function summarizeTurn(direction: string, parsed: unknown): string {
  const kind =
    parsed && typeof parsed === "object" && "kind" in parsed
      ? String((parsed as { kind?: unknown }).kind)
      : "unknown";

  if (direction === "in") {
    switch (kind) {
      case "start":
        return "Started Spotter";
      case "workout":
        return "Logged workout";
      case "food":
        return "Logged food";
      default:
        return "Sent message";
    }
  }

  switch (kind) {
    case "start":
      return "Sent welcome";
    case "workout":
      return "Confirmed workout";
    case "food":
      return "Confirmed food";
    default:
      return "Sent help";
  }
}

export async function handleTurnsGet(db?: SupabaseClient): Promise<Response> {
  const client = db ?? getTextSupabaseClient();
  const { data, error } = await client
    .from("chat_turns")
    .select("sender_hash, direction, parsed, created_at")
    .order("created_at", { ascending: false })
    .limit(5);

  if (error) {
    logTextDbError("chat_turns.select", error);
    return Response.json({ error: "Failed to load turns" }, { status: 500 });
  }

  const turns = (data ?? []).map((row) => ({
    sender_hash: row.sender_hash,
    direction: row.direction,
    summary: summarizeTurn(row.direction, row.parsed),
    created_at: row.created_at,
  }));

  return Response.json({ turns }, { status: 200 });
}

export const Route = createFileRoute("/api/turns")({
  server: {
    handlers: {
      GET: () => handleTurnsGet(),
    },
  },
});
