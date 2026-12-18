import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { verifyStandardWebhookSignature } from "@/lib/linq-webhook";
import { checkRateLimit } from "@/lib/rate-limit";
import { parseSpotterText } from "@/lib/text-parser";
import { getTextSupabaseClient } from "@/lib/text-supabase.server";
import { HELP_SHORT } from "@/lib/text-parser";
import { hashSender, processSpotterTurn, recordOutgoingTurn, withTurnDeadline } from "@/lib/text-turns";

const inFlightWebhooks = new Set<string>();

const MAX_TIMESTAMP_AGE_SECONDS = 300;
const LINQ_SEND_TIMEOUT_MS = 15_000;
const LINQ_PARTNER_API_BASE = "https://api.linqapp.com/api/partner/v3";
const DELIVERY_STATUS_EVENTS = new Set([
  "message.sent",
  "message.delivered",
  "message.failed",
]);

interface LinqWebhookPayload {
  event_type?: string;
  event_id?: string;
  trace_id?: string;
  error_code?: string | number;
  data?: Record<string, unknown>;
  direction?: string;
  sender_handle?: { handle?: string };
  chat?: { id?: string };
  parts?: Array<{ type?: string; value?: string }>;
}

function toSafeErrorCode(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") {
    const normalized = String(value).trim();
    if (normalized && normalized.length <= 64 && /^[a-zA-Z0-9_.-]+$/.test(normalized)) {
      return normalized;
    }
  }
  return "unknown";
}

function isFreshTimestamp(timestampHeader: string | null, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!timestampHeader) return false;
  const parsed = Number.parseInt(timestampHeader.trim(), 10);
  if (!Number.isFinite(parsed)) return false;
  return Math.abs(nowSeconds - parsed) <= MAX_TIMESTAMP_AGE_SECONDS;
}

function extractTextFromParts(parts: unknown): string {
  if (!Array.isArray(parts)) return "";
  return parts
    .filter(
      (p): p is { type: string; value: string } =>
        Boolean(p) &&
        typeof p === "object" &&
        (p as { type?: unknown }).type === "text" &&
        typeof (p as { value?: unknown }).value === "string",
    )
    .map((p) => p.value)
    .join(" ")
    .trim();
}

async function sendLinqMessage(
  chatId: string,
  text: string,
  webhookId: string,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  const apiKey = process.env["LINQ_API_KEY"]?.trim();
  const fromNumber = process.env["LINQ_PHONE_NUMBER"]?.trim();
  if (!apiKey || !fromNumber) {
    return false;
  }

  const response = await fetchFn(
    `${LINQ_PARTNER_API_BASE}/chats/${encodeURIComponent(chatId)}/messages`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "Idempotency-Key": webhookId,
      },
      body: JSON.stringify({
        from: fromNumber,
        message: {
          parts: [{ type: "text", value: text }],
        },
      }),
      signal: AbortSignal.timeout(LINQ_SEND_TIMEOUT_MS),
    },
  );

  return response.ok;
}

export interface WebhookDeps {
  db?: SupabaseClient;
  fetchFn?: typeof fetch;
  nowSeconds?: number;
}

export async function handleLinqWebhookPost(
  { request }: { request: Request },
  deps: WebhookDeps = {},
): Promise<Response> {
  const rawBody = await request.text();
  const webhookId = request.headers.get("webhook-id");
  const webhookTimestamp = request.headers.get("webhook-timestamp");
  const webhookSignature = request.headers.get("webhook-signature");

  if (!isFreshTimestamp(webhookTimestamp, deps.nowSeconds)) {
    return Response.json({ error: "Stale or missing webhook timestamp" }, { status: 401 });
  }

  const secret = process.env["LINQ_WEBHOOK_SECRET"];
  const validSig = verifyStandardWebhookSignature(
    rawBody,
    { webhookId, webhookTimestamp, webhookSignature },
    secret,
  );
  if (!validSig || !webhookId) {
    return Response.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  let payload: LinqWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as LinqWebhookPayload;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (payload.event_type && DELIVERY_STATUS_EVENTS.has(payload.event_type)) {
    const traceId = payload.trace_id || payload.event_id || webhookId;

    if (payload.event_type === "message.failed") {
      const errorCode = toSafeErrorCode(
        payload.data?.["error_code"] ?? payload.data?.["code"] ?? payload.error_code,
      );
      console.warn("[linq-webhook] delivery failed", {
        eventType: payload.event_type,
        traceId,
        errorCode,
      });
    } else {
      console.info("[linq-webhook] delivery status", {
        eventType: payload.event_type,
        traceId,
      });
    }

    return Response.json({ ok: true, eventType: payload.event_type }, { status: 200 });
  }

  if (payload.event_type && payload.event_type !== "message.received") {
    return Response.json({ ok: true, ignored: true }, { status: 200 });
  }

  const msg = (payload.data ?? payload) as LinqWebhookPayload;
  if (msg.direction && msg.direction !== "inbound") {
    return Response.json({ ok: true, ignored: true }, { status: 200 });
  }

  const phone = msg.sender_handle?.handle;
  const chatId = msg.chat?.id;
  const text = extractTextFromParts(msg.parts);

  if (!phone || !chatId || !text) {
    return Response.json({ ok: true, ignored: true }, { status: 200 });
  }

  const db = deps.db ?? getTextSupabaseClient();
  const outWebhookId = `${webhookId}:out`;

  const { data: existingOut } = await db
    .from("chat_turns")
    .select("id")
    .eq("webhook_id", outWebhookId)
    .maybeSingle();

  if (existingOut) {
    return Response.json({ ok: true, duplicate: true }, { status: 200 });
  }

  if (inFlightWebhooks.has(webhookId)) {
    return Response.json({ ok: true, duplicate: true }, { status: 200 });
  }

  inFlightWebhooks.add(webhookId);
  try {
    const { data: existingIn } = await db
      .from("chat_turns")
      .select("id")
      .eq("webhook_id", webhookId)
      .maybeSingle();

    const senderHash = hashSender(phone);
    if (await checkRateLimit(db, `webhook:${senderHash}`, 30)) {
      return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
    }
    let reply: string;
    let parsed: ReturnType<typeof parseSpotterText>["parsed"];

    if (existingIn) {
      const parsedResult = parseSpotterText(text);
      reply = parsedResult.reply;
      parsed = parsedResult.parsed;
    } else {
      const result = await withTurnDeadline(
        processSpotterTurn({
          senderHash,
          text,
          webhookId,
          db,
          deferOutInsert: true,
        }),
        () => {
          const r = parseSpotterText(text);
          return {
            parsed: r.parsed,
            reply: r.parsed.kind === "unknown" ? HELP_SHORT : r.reply,
            saved: false,
          };
        },
        12_000,
      );

      if ("duplicate" in result && result.duplicate) {
        return Response.json({ ok: true, duplicate: true }, { status: 200 });
      }
      reply = result.reply;
      parsed = result.parsed;
    }

    const accepted = await sendLinqMessage(chatId, reply, webhookId, deps.fetchFn);
    if (!accepted) {
      return Response.json({ ok: false, error: "Failed to accept reply" }, { status: 502 });
    }

    await recordOutgoingTurn({
      senderHash,
      reply,
      parsed,
      webhookId: outWebhookId,
      db,
    });

    return Response.json({ ok: true }, { status: 200 });
  } finally {
    inFlightWebhooks.delete(webhookId);
  }
}

export const Route = createFileRoute("/api/linq/webhook")({
  server: {
    handlers: {
      POST: ({ request }) => handleLinqWebhookPost({ request }),
    },
  },
});
