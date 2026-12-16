import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const LINQ_PARTNER_API_BASE = "https://api.linqapp.com/api/partner/v3";
const MERRY_SHIPMAS_INGEST_URL = "https://merryshipmas.com/api/ingest";

export interface StandardWebhookHeaders {
  webhookId: string | null;
  webhookTimestamp: string | null;
  webhookSignature: string | null;
}

export function decodeWebhookSecret(secret: string): Buffer {
  const trimmed = secret.trim();
  if (trimmed.startsWith("whsec_")) {
    return Buffer.from(trimmed.slice("whsec_".length), "base64");
  }
  return Buffer.from(trimmed, "utf8");
}

export function computeStandardWebhookSignature(
  secret: string,
  webhookId: string,
  webhookTimestamp: string,
  rawBody: string,
): string {
  const key = decodeWebhookSecret(secret);
  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  return createHmac("sha256", key).update(signedContent, "utf8").digest("base64");
}

export function verifyStandardWebhookSignature(
  rawBody: string,
  headers: StandardWebhookHeaders,
  secret: string | undefined,
): boolean {
  if (!secret || !secret.trim()) {
    return false;
  }

  const { webhookId, webhookTimestamp, webhookSignature } = headers;
  if (!webhookId || !webhookTimestamp || !webhookSignature) {
    return false;
  }

  const expectedSig = computeStandardWebhookSignature(
    secret,
    webhookId,
    webhookTimestamp,
    rawBody,
  );
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  const candidates = webhookSignature.trim().split(/\s+/);
  for (const candidate of candidates) {
    const [version, sig] = candidate.split(",", 2);
    if (version !== "v1" || !sig) {
      continue;
    }
    const sigBuf = Buffer.from(sig, "utf8");
    if (sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf)) {
      return true;
    }
  }

  return false;
}

export function hashSenderId(sender: string): string {
  return createHash("sha256").update(sender.trim(), "utf8").digest("hex");
}

export interface TelemetryTrackParams {
  eventId: string;
  sender: string;
  channel: "linq";
  fetchFn?: typeof fetch;
}

export async function trackMerryShipmasEvent(params: TelemetryTrackParams): Promise<boolean> {
  const ingestKey = process.env["MS_INGEST_KEY"]?.trim();
  if (!ingestKey) {
    return false;
  }

  const fetchImpl = params.fetchFn ?? fetch;
  const hashedSenderId = hashSenderId(params.sender);

  try {
    const response = await fetchImpl(MERRY_SHIPMAS_INGEST_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${ingestKey}`,
      },
      body: JSON.stringify({
        eventId: params.eventId,
        senderId: hashedSenderId,
        channel: params.channel,
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export interface SendLinqReplyParams {
  chatId: string;
  text: string;
  fetchFn?: typeof fetch;
}

export async function sendLinqReply(
  params: SendLinqReplyParams,
): Promise<{ sent: boolean; gated: boolean }> {
  if (process.env["LINQ_SEND_ENABLED"] !== "true") {
    return { sent: false, gated: true };
  }

  const apiKey = process.env["LINQ_API_KEY"]?.trim() || process.env["LINQ_API_TOKEN"]?.trim();
  if (!apiKey) {
    return { sent: false, gated: false };
  }

  const fetchImpl = params.fetchFn ?? fetch;
  const response = await fetchImpl(
    `${LINQ_PARTNER_API_BASE}/chats/${encodeURIComponent(params.chatId)}/messages`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        message: {
          parts: [{ type: "text", value: params.text }],
        },
      }),
    },
  );

  return { sent: response.ok, gated: false };
}
