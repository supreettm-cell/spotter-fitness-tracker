import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getTextSupabaseClient } from "@/lib/text-supabase.server";
import { logTextDbError } from "@/lib/text-turns";

export async function handleTextSyncAckPost(
  request: Request,
  db?: SupabaseClient,
): Promise<Response> {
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
