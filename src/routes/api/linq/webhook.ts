import { waitUntil } from "@vercel/functions";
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
const LINQ_SEND_TIMEOUT_MS = 8_000;
const LINQ_SEND_MAX_RETRIES = 1;
const LINQ_PARTNER_API_BASE = "https://api.linqapp.com/api/partner/v3";
const linqFetch = fetch;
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
  fetchFn: typeof fetch = linqFetch,
): Promise<boolean> {
  const apiKey = process.env["LINQ_API_KEY"]?.trim();
  const fromNumber = process.env["LINQ_PHONE_NUMBER"]?.trim();
  if (!apiKey || !fromNumber) {
    return false;
  }

  const url = `${LINQ_PARTNER_API_BASE}/chats/${encodeURIComponent(chatId)}/messages`;
  const init: RequestInit = {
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
  };

  for (let attempt = 0; attempt <= LINQ_SEND_MAX_RETRIES; attempt++) {
    try {
      const response = await fetchFn(url, {
        ...init,
        signal: AbortSignal.timeout(LINQ_SEND_TIMEOUT_MS),
      });
      if (response.ok) {
        return true;
      }
      const body = await response.text().catch(() => "");
      console.warn("[linq-webhook] send failed", {
        webhookId,
        status: response.status,
        body: body.slice(0, 500),
      });
    } catch {
      // Retry once on network/timeout error
    }
  }

  return false;
}

export interface WebhookDeps {
  db?: SupabaseClient;
  fetchFn?: typeof fetch;
  nowSeconds?: number;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export async function handleLinqWebhookPost(
  { request }: { request: Request },
  deps: WebhookDeps = {},
): Promise<Response> {
  const rawBody = await request.text();
  const webhookId = request.headers.get("webhook-id");
  const webhookTimestamp = request.headers.get("webhook-timestamp");
  const webhookSignature = request.headers.get("webhook-signature");

  console.log("[linq-webhook] received", { webhookId });

  if (!isFreshTimestamp(webhookTimestamp, deps.nowSeconds)) {
    console.warn("[linq-webhook] signature failed", {
      webhookId,
      reason: "stale_or_missing_timestamp",
    });
    return Response.json({ error: "Stale or missing webhook timestamp" }, { status: 401 });
  }

  const secret = process.env["LINQ_WEBHOOK_SECRET"];
  const validSig = verifyStandardWebhookSignature(
    rawBody,
    { webhookId, webhookTimestamp, webhookSignature },
    secret,
  );
  if (!validSig || !webhookId) {
    console.warn("[linq-webhook] signature failed", {
      webhookId,
      reason: "invalid_signature",
    });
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

  const dedupeId = payload.event_id || webhookId;
  if (inFlightWebhooks.has(dedupeId)) {
    return Response.json({ ok: true, duplicate: true }, { status: 200 });
  }

  const db = deps.db ?? getTextSupabaseClient();
  const outWebhookId = `${webhookId}:out`;
  const waitUntilFn = deps.waitUntil ?? waitUntil;

  inFlightWebhooks.add(dedupeId);
  const work = (async () => {
    let replySent = false;
    try {
      const senderHash = hashSender(phone);
      const dbReadStart = Date.now();
      const [{ data: existingOut }, { data: existingIn }, rateLimited] = await Promise.all([
        db.from("chat_turns").select("id").eq("webhook_id", outWebhookId).maybeSingle(),
        db.from("chat_turns").select("id").eq("webhook_id", webhookId).maybeSingle(),
        checkRateLimit(db, `webhook:${senderHash}`, 30),
      ]);
      const preDbMs = Date.now() - dbReadStart;

      if (existingOut || rateLimited) {
        return;
      }

      let reply: string;
      let parsed: ReturnType<typeof parseSpotterText>["parsed"];
      let parseMs = 0;
      let dbMs = preDbMs;
      let aiMs = 0;

      if (existingIn) {
        const pStart = Date.now();
        const parsedResult = parseSpotterText(text);
        parseMs = Date.now() - pStart;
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
              timings: { parseMs: 0, dbMs: 0, aiMs: 0 },
            };
          },
          12_000,
        );

        if ("duplicate" in result && result.duplicate) {
          return;
        }
        reply = result.reply;
        parsed = result.parsed;
        if ("timings" in result && result.timings) {
          parseMs = result.timings.parseMs;
          dbMs += result.timings.dbMs;
          aiMs = result.timings.aiMs;
        }
      }

      const sendStart = Date.now();
      const accepted = await sendLinqMessage(chatId, reply, webhookId, deps.fetchFn);
      const sendMs = Date.now() - sendStart;

      if (accepted) {
        replySent = true;
        await recordOutgoingTurn({
          senderHash,
          reply,
          parsed,
          webhookId: outWebhookId,
          db,
        });
      }

      console.info("[linq-webhook] turn", {
        webhookId,
        parseMs,
        dbMs,
        aiMs,
        sendMs,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[linq-webhook] failed", { webhookId, message });
      if (!replySent) {
        await sendLinqMessage(chatId, HELP_SHORT, webhookId, deps.fetchFn).catch(() => false);
      }
    } finally {
      inFlightWebhooks.delete(dedupeId);
    }
  })();

  waitUntilFn(work);
  return Response.json({ ok: true }, { status: 200 });
}

export const Route = createFileRoute("/api/linq/webhook")({
  server: {
    handlers: {
      POST: ({ request }) => handleLinqWebhookPost({ request }),
    },
  },
});
