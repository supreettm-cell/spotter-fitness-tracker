import { createFileRoute } from "@tanstack/react-router";
import { handleSpotterMessage, processSpotterBrain } from "@/lib/message-handler";
import {
  sendLinqReply,
  trackMerryShipmasEvent,
  verifyStandardWebhookSignature,
} from "@/lib/linq-webhook";

export interface LinqWebhookDeps {
  fetchFn?: typeof fetch;
}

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
  data?: {
    id?: string;
    chat_id?: string;
    from?: string;
    sender?: string;
    text?: string;
    parts?: Array<{ type?: string; value?: string }>;
    created_at?: string | number;
    error_code?: string | number;
    code?: string | number;
  };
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

function extractMessageText(data: NonNullable<LinqWebhookPayload["data"]>): string {
  if (typeof data.text === "string" && data.text.trim()) {
    return data.text.trim();
  }
  if (Array.isArray(data.parts)) {
    const textPart = data.parts.find(
      (part) => part.type === "text" && typeof part.value === "string" && part.value.trim(),
    );
    if (textPart?.value) {
      return textPart.value.trim();
    }
  }
  return "";
}

export async function handleLinqWebhookPost(
  { request }: { request: Request },
  deps: LinqWebhookDeps = {},
): Promise<Response> {
  const rawBody = await request.text();
  const secret = process.env["LINQ_WEBHOOK_SECRET"];

  const verified = verifyStandardWebhookSignature(
    rawBody,
    {
      webhookId: request.headers.get("webhook-id"),
      webhookTimestamp: request.headers.get("webhook-timestamp"),
      webhookSignature: request.headers.get("webhook-signature"),
    },
    secret,
  );

  if (!verified) {
    return Response.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  let payload: LinqWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as LinqWebhookPayload;
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  if (payload.event_type && DELIVERY_STATUS_EVENTS.has(payload.event_type)) {
    const traceId =
      payload.trace_id || payload.event_id || request.headers.get("webhook-id") || "unknown";

    if (payload.event_type === "message.failed") {
      const errorCode = toSafeErrorCode(
        payload.data?.error_code ?? payload.data?.code ?? payload.error_code,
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

  if (payload.event_type !== "message.received" || !payload.data) {
    return Response.json({ ok: true, ignored: true }, { status: 200 });
  }

  const eventId = payload.event_id || payload.data.id || request.headers.get("webhook-id") || "";
  const chatId = payload.data.chat_id || "";
  const sender = payload.data.from || payload.data.sender || "";
  const text = extractMessageText(payload.data);

  if (!eventId || !chatId || !text) {
    return Response.json({ error: "Missing required message fields" }, { status: 400 });
  }

  const timestamp =
    typeof payload.data.created_at === "number"
      ? payload.data.created_at
      : payload.data.created_at
        ? Date.parse(payload.data.created_at) || Date.now()
        : Date.now();

  const dedupeResult = handleSpotterMessage(chatId, {
    eventId,
    text,
    sender: sender || "user",
    timestamp,
  });

  if (dedupeResult.duplicate) {
    return Response.json({ ok: true, duplicate: true }, { status: 200 });
  }

  const brainResult = processSpotterBrain(chatId, text, { webTestMode: false });

  if (sender) {
    await trackMerryShipmasEvent({
      eventId,
      sender,
      channel: "linq",
      fetchFn: deps.fetchFn,
    });
  }

  const sendResult = await sendLinqReply({
    chatId,
    text: brainResult.reply,
    fetchFn: deps.fetchFn,
  });

  return Response.json(
    {
      ok: true,
      duplicate: false,
      reply: brainResult.reply,
      sent: sendResult.sent,
      gated: sendResult.gated,
    },
    { status: 200 },
  );
}

export const Route = createFileRoute("/api/webhooks/linq")({
  server: {
    handlers: {
      POST: handleLinqWebhookPost,
    },
  },
});
