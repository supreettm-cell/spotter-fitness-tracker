import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeStandardWebhookSignature,
  hashSenderId,
  verifyStandardWebhookSignature,
} from "@/lib/linq-webhook";
import { defaultMessageHandler } from "@/lib/message-handler";
import { handleLinqWebhookPost, Route as LinqWebhookRoute } from "@/routes/api/webhooks/linq";

const TEST_SECRET = `whsec_${Buffer.from("super-secret-linq-key-123456").toString("base64")}`;

function makeSignedRequest(body: unknown, secret = TEST_SECRET, webhookId = "wh_msg_1") {
  const rawBody = JSON.stringify(body);
  const timestamp = "1734177365";
  const sig = computeStandardWebhookSignature(secret, webhookId, timestamp, rawBody);

  return new Request("http://localhost/api/webhooks/linq", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": webhookId,
      "webhook-timestamp": timestamp,
      "webhook-signature": `v1,${sig}`,
    },
    body: rawBody,
  });
}

describe("POST /api/webhooks/linq", () => {
  beforeEach(() => {
    defaultMessageHandler.reset();
    vi.stubEnv("LINQ_WEBHOOK_SECRET", TEST_SECRET);
    vi.stubEnv("MS_INGEST_KEY", "ms_test_ingest_key");
    vi.stubEnv("LINQ_SEND_ENABLED", "false");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("wires POST handler on /api/webhooks/linq", () => {
    const serverConfig = LinqWebhookRoute.options.server as
      | { handlers?: { POST?: unknown } }
      | undefined;
    expect(typeof serverConfig?.handlers?.POST).toBe("function");
  });

  it("verifies valid Standard Webhooks whsec_ signature and rejects invalid signatures", () => {
    const rawBody = JSON.stringify({ hello: "world" });
    const sig = computeStandardWebhookSignature(TEST_SECRET, "wh_1", "1734177365", rawBody);

    expect(
      verifyStandardWebhookSignature(
        rawBody,
        {
          webhookId: "wh_1",
          webhookTimestamp: "1734177365",
          webhookSignature: `v1,${sig}`,
        },
        TEST_SECRET,
      ),
    ).toBe(true);

    expect(
      verifyStandardWebhookSignature(
        rawBody,
        {
          webhookId: "wh_1",
          webhookTimestamp: "1734177365",
          webhookSignature: "v1,invalid-signature",
        },
        TEST_SECRET,
      ),
    ).toBe(false);
  });

  it("returns 401 for invalid webhook signature", async () => {
    const request = new Request("http://localhost/api/webhooks/linq", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-id": "wh_1",
        "webhook-timestamp": "1734177365",
        "webhook-signature": "v1,bad-sig",
      },
      body: JSON.stringify({ event_type: "message.received" }),
    });

    const response = await handleLinqWebhookPost({ request });
    expect(response.status).toBe(401);
  });

  it("deduplicates by eventId, tracks hashed senderId on channel linq, and gates live sends", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const payload = {
      event_type: "message.received",
      event_id: "evt_linq_100",
      data: {
        chat_id: "chat_abc",
        from: "+15551234567",
        text: "Bench 3x5 80kg",
      },
    };

    const firstRes = await handleLinqWebhookPost(
      { request: makeSignedRequest(payload) },
      { fetchFn: fetchMock as unknown as typeof fetch },
    );
    expect(firstRes.status).toBe(200);
    const firstJson = (await firstRes.json()) as {
      ok: boolean;
      duplicate: boolean;
      sent: boolean;
      gated: boolean;
      reply: string;
    };
    expect(firstJson.ok).toBe(true);
    expect(firstJson.duplicate).toBe(false);
    expect(firstJson.sent).toBe(false);
    expect(firstJson.gated).toBe(true);
    expect(firstJson.reply).toBeTruthy();

    // Only telemetry should have been called (live send is gated)
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://merryshipmas.com/api/ingest");
    const sentBody = JSON.parse(String(init.body)) as {
      eventId: string;
      senderId: string;
      channel: string;
    };
    expect(sentBody.eventId).toBe("evt_linq_100");
    expect(sentBody.senderId).toBe(hashSenderId("+15551234567"));
    expect(sentBody.channel).toBe("linq");
    expect(String(init.body)).not.toContain("+15551234567");
    expect(String(init.body)).not.toContain("Bench 3x5 80kg");

    // Duplicate eventId should not re-track or re-process
    const secondRes = await handleLinqWebhookPost(
      { request: makeSignedRequest(payload, TEST_SECRET, "wh_msg_2") },
      { fetchFn: fetchMock as unknown as typeof fetch },
    );
    expect(secondRes.status).toBe(200);
    const secondJson = (await secondRes.json()) as { ok: boolean; duplicate: boolean };
    expect(secondJson.ok).toBe(true);
    expect(secondJson.duplicate).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not block reply when MS_INGEST_KEY telemetry throws", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("network down"));
    const payload = {
      event_type: "message.received",
      event_id: "evt_linq_200",
      data: {
        chat_id: "chat_xyz",
        from: "+15559876543",
        text: "Chicken 40g protein",
      },
    };

    const res = await handleLinqWebhookPost(
      { request: makeSignedRequest(payload) },
      { fetchFn: fetchMock as unknown as typeof fetch },
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; reply: string };
    expect(json.ok).toBe(true);
    expect(json.reply).toBeTruthy();
  });

  it.each(["message.sent", "message.delivered"] as const)(
    "acknowledges %s with 200, logs sanitized diagnostics, and does not process or reply",
    async (eventType) => {
      const fetchMock = vi.fn();
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      const payload = {
        event_type: eventType,
        event_id: `evt_${eventType}_1`,
        trace_id: "trace_abc_123",
        data: {
          chat_id: "chat_status_1",
          from: "+15550001111",
          text: "Secret workout body",
        },
      };

      const res = await handleLinqWebhookPost(
        { request: makeSignedRequest(payload, TEST_SECRET, "wh_status_1") },
        { fetchFn: fetchMock as unknown as typeof fetch },
      );

      expect(res.status).toBe(200);
      const json = (await res.json()) as { ok: boolean; eventType: string };
      expect(json).toEqual({ ok: true, eventType });
      expect(fetchMock).not.toHaveBeenCalled();

      expect(infoSpy).toHaveBeenCalledTimes(1);
      const logged = JSON.stringify(infoSpy.mock.calls[0]);
      expect(logged).toContain(eventType);
      expect(logged).toContain("trace_abc_123");
      expect(logged).not.toContain("+15550001111");
      expect(logged).not.toContain("Secret workout body");
      expect(logged).not.toContain(TEST_SECRET);
    },
  );

  it("acknowledges message.failed with 200, logs sanitized error code, and does not process or reply", async () => {
    const fetchMock = vi.fn();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const payload = {
      event_type: "message.failed",
      event_id: "evt_failed_1",
      trace_id: "trace_fail_456",
      data: {
        chat_id: "chat_status_2",
        from: "+15550002222",
        text: "Sensitive message",
        error_code: "CARRIER_REJECTED",
      },
    };

    const res = await handleLinqWebhookPost(
      { request: makeSignedRequest(payload, TEST_SECRET, "wh_failed_1") },
      { fetchFn: fetchMock as unknown as typeof fetch },
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; eventType: string };
    expect(json).toEqual({ ok: true, eventType: "message.failed" });
    expect(fetchMock).not.toHaveBeenCalled();

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(warnSpy.mock.calls[0]);
    expect(logged).toContain("message.failed");
    expect(logged).toContain("trace_fail_456");
    expect(logged).toContain("CARRIER_REJECTED");
    expect(logged).not.toContain("+15550002222");
    expect(logged).not.toContain("Sensitive message");
    expect(logged).not.toContain(TEST_SECRET);
  });

  it.each(["message.sent", "message.delivered", "message.failed"] as const)(
    "returns 401 for %s with invalid webhook signature",
    async (eventType) => {
      const request = new Request("http://localhost/api/webhooks/linq", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "webhook-id": "wh_bad_1",
          "webhook-timestamp": "1734177365",
          "webhook-signature": "v1,bad-sig",
        },
        body: JSON.stringify({ event_type: eventType, event_id: "evt_bad_1" }),
      });

      const response = await handleLinqWebhookPost({ request });
      expect(response.status).toBe(401);
    },
  );
});
