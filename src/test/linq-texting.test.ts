import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { computeStandardWebhookSignature } from "@/lib/linq-webhook";
import { parseSpotterText } from "@/lib/text-parser";
import { handleLinqWebhookPost } from "@/routes/api/linq/webhook";

const TEST_SECRET = "whsec_dGVzdC1zZWNyZXQtZm9yLXNwb3R0ZXI=";

function createMockDb(existingWebhookId?: string) {
  const insertedTurns: Array<Record<string, unknown>> = [];
  const upsertedUsers: Array<Record<string, unknown>> = [];

  const db = {
    from(table: string) {
      if (table === "text_users") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => ({
                data: upsertedUsers.find((u) => u["phone_hash"] === val) ?? null,
                error: null,
              }),
            }),
          }),
          upsert: vi.fn(async (row: Record<string, unknown>) => {
            upsertedUsers.push(row);
            return { error: null };
          }),
        };
      }
      if (table === "chat_turns") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => ({
                data:
                  existingWebhookId &&
                  (val === existingWebhookId || val === `${existingWebhookId}:out`)
                    ? { id: "existing-id" }
                    : null,
                error: null,
              }),
            }),
          }),
          insert: vi.fn(async (row: Record<string, unknown>) => {
            insertedTurns.push(row);
            return { error: null };
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  } as unknown as SupabaseClient;

  return { db, insertedTurns, upsertedUsers };
}

function makeWebhookRequest(
  body: unknown,
  opts: {
    webhookId?: string;
    timestamp?: number;
    signature?: string;
    secret?: string;
  } = {},
) {
  const rawBody = JSON.stringify(body);
  const webhookId = opts.webhookId ?? "msg_123";
  const timestamp = String(opts.timestamp ?? Math.floor(Date.now() / 1000));
  const sig =
    opts.signature ??
    `v1,${computeStandardWebhookSignature(opts.secret ?? TEST_SECRET, webhookId, timestamp, rawBody)}`;

  return new Request("http://localhost/api/linq/webhook", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": webhookId,
      "webhook-timestamp": timestamp,
      "webhook-signature": sig,
    },
    body: rawBody,
  });
}

describe("Spotter Linq texting", () => {
  it("rejects bad signature and old timestamp with 401", async () => {
    process.env["LINQ_WEBHOOK_SECRET"] = TEST_SECRET;
    const now = 1_700_000_000;

    const badSigReq = makeWebhookRequest(
      { event_type: "message.received" },
      { timestamp: now, signature: "v1,invalid-signature" },
    );
    const badSigRes = await handleLinqWebhookPost({ request: badSigReq }, { nowSeconds: now });
    expect(badSigRes.status).toBe(401);

    const oldTsReq = makeWebhookRequest(
      { event_type: "message.received" },
      { timestamp: now - 301 },
    );
    const oldTsRes = await handleLinqWebhookPost({ request: oldTsReq }, { nowSeconds: now });
    expect(oldTsRes.status).toBe(401);
  });

  it("handles START by saving text_users and returning welcome reply", async () => {
    process.env["LINQ_WEBHOOK_SECRET"] = TEST_SECRET;
    process.env["SENDER_HASH_SECRET"] = "test-hash-secret";
    process.env["LINQ_API_KEY"] = "test-linq-key";
    process.env["LINQ_PHONE_NUMBER"] = "+15550001111";

    const now = 1_700_000_000;
    const { db, insertedTurns, upsertedUsers } = createMockDb();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const req = makeWebhookRequest(
      {
        event_type: "message.received",
        direction: "inbound",
        sender_handle: { handle: "+15551234567" },
        chat: { id: "chat_abc" },
        parts: [{ type: "text", value: "START" }],
      },
      { timestamp: now },
    );

    const pending: Promise<unknown>[] = [];
    const res = await handleLinqWebhookPost(
      { request: req },
      {
        db,
        fetchFn: fetchMock as unknown as typeof fetch,
        nowSeconds: now,
        waitUntil: (p) => pending.push(p),
      },
    );
    await Promise.all(pending);

    expect(res.status).toBe(200);
    expect(upsertedUsers).toHaveLength(1);
    expect(String(upsertedUsers[0]?.["phone_hash"])).toMatch(/^u_[0-9a-f]{24}$/);
    expect(insertedTurns).toHaveLength(2);
    expect(insertedTurns[0]?.["direction"]).toBe("in");
    expect(insertedTurns[1]?.["direction"]).toBe("out");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("parses workout text", () => {
    const result = parseSpotterText("squat 3x8 50kg");
    expect(result.parsed).toEqual({
      kind: "workout",
      exercise: "Squat",
      sets: 3,
      reps: 8,
      weight: 50,
      unit: "kg",
    });
    expect(result.reply).toContain("Squat");
    expect(result.reply).toContain("3x8");
  });

  it("parses single-set workout shorthand", () => {
    for (const input of ["squat 50kg x8", "squat 8 reps 50kg", "squat 50 x 8"]) {
      const result = parseSpotterText(input);
      expect(result.parsed).toEqual({
        kind: "workout",
        exercise: "Squat",
        sets: 1,
        reps: 8,
        weight: 50,
        unit: "kg",
      });
      expect(result.reply).toBe("Logged Squat: 1x8 @ 50kg.");
    }

    const multi = parseSpotterText("squat 3x8 50kg");
    expect(multi.parsed).toEqual({
      kind: "workout",
      exercise: "Squat",
      sets: 3,
      reps: 8,
      weight: 50,
      unit: "kg",
    });
  });

  it("parses food text", () => {
    const result = parseSpotterText("2 eggs and dal");
    expect(result.parsed).toEqual({
      kind: "food",
      items: [
        { name: "eggs", quantity: 2 },
        { name: "dal", quantity: 1 },
      ],
    });
    expect(result.reply).toBe("Logged food: 2 eggs, 1 dal (21g protein, 290 kcal).");
  });

  it("parses food macros in texts", () => {
    const r1 = parseSpotterText("chicken rice 40p 600kcal");
    expect(r1.parsed).toEqual({
      kind: "food",
      items: [{ name: "chicken rice", quantity: 1 }],
      protein_grams: 40,
      calories: 600,
    });
    expect(r1.reply).toBe("Logged food: chicken rice (40g protein, 600 kcal).");

    const r2 = parseSpotterText("paneer roll 25g protein 450 cal");
    expect(r2.parsed).toEqual({
      kind: "food",
      items: [{ name: "paneer roll", quantity: 1 }],
      protein_grams: 25,
      calories: 450,
    });
    expect(r2.reply).toBe("Logged food: paneer roll (25g protein, 450 kcal).");

    const r3 = parseSpotterText("2 eggs 12p");
    expect(r3.parsed).toEqual({
      kind: "food",
      items: [{ name: "eggs", quantity: 2 }],
      protein_grams: 12,
      calories: 140,
    });
    expect(r3.reply).toBe("Logged food: 2 eggs (12g protein, 140 kcal).");

    const r4 = parseSpotterText("200g tofu");
    expect(r4.parsed).toEqual({
      kind: "food",
      items: [{ name: "tofu", quantity: 200, unit: "g" }],
    });
    expect(r4.reply).toBe(
      "Logged food: 200g tofu (0g protein, 0 kcal). Add macros like 30p 400kcal next time.",
    );

    const r5 = parseSpotterText("biryani 30p 700 cal");
    expect(r5.parsed).toEqual({
      kind: "food",
      items: [{ name: "biryani", quantity: 1 }],
      protein_grams: 30,
      calories: 700,
    });
    expect(r5.reply).toBe("Logged food: biryani (30g protein, 700 kcal).");

    const r6 = parseSpotterText("pizza 20p 800kcal");
    expect(r6.parsed).toEqual({
      kind: "food",
      items: [{ name: "pizza", quantity: 1 }],
      protein_grams: 20,
      calories: 800,
    });
    expect(r6.reply).toBe("Logged food: pizza (20g protein, 800 kcal).");

    const r7 = parseSpotterText("squat 3x8 50kg");
    expect(r7.parsed.kind).toBe("workout");
  });

  it("skips duplicate webhook_id with 200", async () => {
    process.env["LINQ_WEBHOOK_SECRET"] = TEST_SECRET;
    const now = 1_700_000_000;
    const { db, insertedTurns } = createMockDb("msg_dup");
    const fetchMock = vi.fn();

    const req = makeWebhookRequest(
      {
        event_type: "message.received",
        direction: "inbound",
        sender_handle: { handle: "+15551234567" },
        chat: { id: "chat_abc" },
        parts: [{ type: "text", value: "squat 3x8 50kg" }],
      },
      { webhookId: "msg_dup", timestamp: now },
    );

    const pending: Promise<unknown>[] = [];
    const res = await handleLinqWebhookPost(
      { request: req },
      {
        db,
        fetchFn: fetchMock as unknown as typeof fetch,
        nowSeconds: now,
        waitUntil: (p) => pending.push(p),
      },
    );
    await Promise.all(pending);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(insertedTurns).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("handles concurrent duplicate webhook_id (23505) with 200 and no SMS reply", async () => {
    process.env["LINQ_WEBHOOK_SECRET"] = TEST_SECRET;
    process.env["SENDER_HASH_SECRET"] = "test-hash-secret";
    const now = 1_700_000_000;
    const { db } = createMockDb();
    const fetchMock = vi.fn();

    // Override chat_turns.insert to simulate a concurrent 23505 unique violation
    const origFrom = db.from.bind(db);
    (db as unknown as { from: (t: string) => unknown }).from = (table: string) => {
      const builder = origFrom(table) as unknown as Record<string, unknown>;
      if (table === "chat_turns") {
        builder["insert"] = vi.fn(async () => ({
          error: { code: "23505", message: "duplicate key value violates unique constraint" },
        }));
      }
      return builder;
    };

    const req = makeWebhookRequest(
      {
        event_type: "message.received",
        direction: "inbound",
        sender_handle: { handle: "+15551234567" },
        chat: { id: "chat_abc" },
        parts: [{ type: "text", value: "squat 3x8 50kg" }],
      },
      { webhookId: "msg_race", timestamp: now },
    );

    const pending: Promise<unknown>[] = [];
    const res = await handleLinqWebhookPost(
      { request: req },
      {
        db,
        fetchFn: fetchMock as unknown as typeof fetch,
        nowSeconds: now,
        waitUntil: (p) => pending.push(p),
      },
    );
    await Promise.all(pending);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retries failed delivery without duplicating incoming turn, then skips subsequent duplicates", async () => {
    process.env["LINQ_WEBHOOK_SECRET"] = TEST_SECRET;
    process.env["SENDER_HASH_SECRET"] = "test-hash-secret";
    process.env["LINQ_API_KEY"] = "test-linq-key";
    process.env["LINQ_PHONE_NUMBER"] = "+15550001111";

    const now = 1_700_000_000;
    const insertedTurns: Array<Record<string, unknown>> = [];
    const db = {
      from: () => ({
        select: () => ({
          eq: (_col: string, val: string) => ({
            maybeSingle: async () => {
              const found = insertedTurns.find((t) => t["webhook_id"] === val);
              return { data: found ? { id: "row-id" } : null, error: null };
            },
          }),
        }),
        insert: async (row: Record<string, unknown>) => {
          insertedTurns.push(row);
          return { error: null };
        },
      }),
    } as unknown as SupabaseClient;

    const makeReq = () =>
      makeWebhookRequest(
        {
          event_type: "message.received",
          direction: "inbound",
          sender_handle: { handle: "+15551234567" },
          chat: { id: "chat_abc" },
          parts: [{ type: "text", value: "squat 3x8 50kg" }],
        },
        { webhookId: "msg_retry", timestamp: now },
      );

    // 1. First attempt: Linq delivery fails -> 502, only incoming turn saved
    const failFetch = vi.fn(async () => new Response("upstream error", { status: 500 }));
    const pending1: Promise<unknown>[] = [];
    const res1 = await handleLinqWebhookPost(
      { request: makeReq() },
      {
        db,
        fetchFn: failFetch as unknown as typeof fetch,
        nowSeconds: now,
        waitUntil: (p) => pending1.push(p),
      },
    );
    await Promise.all(pending1);
    expect(res1.status).toBe(200);
    expect(insertedTurns).toHaveLength(1);
    expect(insertedTurns[0]?.["direction"]).toBe("in");
    expect(((failFetch.mock.calls[0] as unknown[] | undefined)?.[1] as RequestInit | undefined)?.headers).toMatchObject({
      "Idempotency-Key": "msg_retry",
    });

    // 2. Retry: Linq accepts (202) -> 200, outgoing turn saved, same Idempotency-Key, no duplicate incoming turn
    const okFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 202 }));
    const pending2: Promise<unknown>[] = [];
    const res2 = await handleLinqWebhookPost(
      { request: makeReq() },
      {
        db,
        fetchFn: okFetch as unknown as typeof fetch,
        nowSeconds: now,
        waitUntil: (p) => pending2.push(p),
      },
    );
    await Promise.all(pending2);
    expect(res2.status).toBe(200);
    expect(insertedTurns).toHaveLength(2);
    expect(insertedTurns[1]?.["direction"]).toBe("out");
    expect(insertedTurns[1]?.["webhook_id"]).toBe("msg_retry:out");
    expect(((okFetch.mock.calls[0] as unknown[] | undefined)?.[1] as RequestInit | undefined)?.headers).toMatchObject({
      "Idempotency-Key": "msg_retry",
    });

    // 3. Subsequent duplicate after success -> 200, no SMS sent
    const dupFetch = vi.fn();
    const pending3: Promise<unknown>[] = [];
    const res3 = await handleLinqWebhookPost(
      { request: makeReq() },
      {
        db,
        fetchFn: dupFetch as unknown as typeof fetch,
        nowSeconds: now,
        waitUntil: (p) => pending3.push(p),
      },
    );
    await Promise.all(pending3);
    expect(res3.status).toBe(200);
    expect(await res3.json()).toEqual({ ok: true });
    expect(dupFetch).not.toHaveBeenCalled();
  });

  it("prevents concurrent retries from sending duplicate replies", async () => {
    process.env["LINQ_WEBHOOK_SECRET"] = TEST_SECRET;
    process.env["SENDER_HASH_SECRET"] = "test-hash-secret";
    process.env["LINQ_API_KEY"] = "test-linq-key";
    process.env["LINQ_PHONE_NUMBER"] = "+15550001111";

    const now = 1_700_000_000;
    const { db } = createMockDb();

    let resolveFetch!: (res: Response) => void;
    const slowFetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const makeReq = () =>
      makeWebhookRequest(
        {
          event_type: "message.received",
          direction: "inbound",
          sender_handle: { handle: "+15551234567" },
          chat: { id: "chat_abc" },
          parts: [{ type: "text", value: "squat 3x8 50kg" }],
        },
        { webhookId: "msg_concurrent", timestamp: now },
      );

    const p1 = handleLinqWebhookPost(
      { request: makeReq() },
      { db, fetchFn: slowFetch as unknown as typeof fetch, nowSeconds: now },
    );
    // Allow p1 to reach slowFetch
    await new Promise((r) => setTimeout(r, 10));

    const res2 = await handleLinqWebhookPost(
      { request: makeReq() },
      { db, fetchFn: slowFetch as unknown as typeof fetch, nowSeconds: now },
    );
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ ok: true, duplicate: true });
    expect(slowFetch).toHaveBeenCalledTimes(1);

    resolveFetch(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const res1 = await p1;
    expect(res1.status).toBe(200);
  });
});

describe("sanitized DB diagnostic logging", () => {
  it("logs context and code without exposing sensitive data in message or hint", async () => {
    const { processSpotterTurn, recordOutgoingTurn } = await import("@/lib/text-turns");
    const { handleTurnsGet } = await import("@/routes/api/turns");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const dbError = {
        code: "42703",
        message: "column parsed does not exist; canary_message_secret",
        hint: "Check schema; canary_hint_secret",
      };
      const failingDb = {
        from: (table: string) => ({
          upsert: async () => ({ error: dbError }),
          insert: async () => ({ error: dbError }),
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
            order: () => ({
              limit: async () => ({ data: null, error: dbError }),
            }),
          }),
        }),
      } as unknown as SupabaseClient;

      await processSpotterTurn({
        senderHash: "u_sensitive_hash_1234",
        text: "START",
        db: failingDb,
      });

      await processSpotterTurn({
        senderHash: "u_sensitive_hash_1234",
        text: "squat 3x8 50kg",
        db: failingDb,
      });

      await recordOutgoingTurn({
        senderHash: "u_sensitive_hash_1234",
        reply: "Logged squat",
        parsed: { kind: "workout", exercise: "Squat", sets: 3, reps: 8, weight: 50, unit: "kg" },
        db: failingDb,
      });

      const turnsRes = await handleTurnsGet(failingDb);
      expect(turnsRes.status).toBe(500);

      const contexts = errSpy.mock.calls.map((c) => (c[1] as { context: string }).context);
      expect(contexts).toEqual([
        "text_users.upsert",
        "chat_turns.insert.in",
        "chat_turns.insert.out_deferred",
        "chat_turns.select",
      ]);

      const serialized = JSON.stringify(errSpy.mock.calls);
      expect(serialized).not.toContain("u_sensitive_hash_1234");
      expect(serialized).not.toContain("secret_body_text");
      expect(serialized).not.toContain("squat 3x8 50kg");
      expect(serialized).not.toContain("canary_message_secret");
      expect(serialized).not.toContain("canary_hint_secret");
      expect(serialized).toContain("42703");
    } finally {
      errSpy.mockRestore();
    }
  });

  it("does not log expected 23505 duplicate-webhook errors", async () => {
    const { processSpotterTurn } = await import("@/lib/text-turns");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const dupDb = {
        from: () => ({
          insert: async () => ({ error: { code: "23505", message: "duplicate key" } }),
        }),
      } as unknown as SupabaseClient;

      const result = await processSpotterTurn({
        senderHash: "u_dup_hash",
        text: "squat 3x8 50kg",
        webhookId: "msg_dup_1",
        db: dupDb,
      });

      expect(result.duplicate).toBe(true);
      expect(errSpy).not.toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
    }
  });
});

describe("POST /api/linq/webhook delivery status events", () => {
  const TEST_SECRET = `whsec_${Buffer.from("super-secret-linq-key-123456").toString("base64")}`;

  it.each(["message.sent", "message.delivered"] as const)(
    "acknowledges %s with 200, logs sanitized diagnostics, and does not process or reply",
    async (eventType) => {
      const { handleLinqWebhookPost } = await import("@/routes/api/linq/webhook");
      const { computeStandardWebhookSignature } = await import("@/lib/linq-webhook");

      vi.stubEnv("LINQ_WEBHOOK_SECRET", TEST_SECRET);
      const nowSeconds = Math.floor(Date.now() / 1000);
      const webhookId = `wh_${eventType}_1`;
      const rawBody = JSON.stringify({
        event_type: eventType,
        event_id: `evt_${eventType}_1`,
        trace_id: "trace_active_123",
        data: {
          chat_id: "chat_active_1",
          from: "+15550001111",
          text: "Secret workout body",
        },
      });
      const sig = computeStandardWebhookSignature(
        TEST_SECRET,
        webhookId,
        String(nowSeconds),
        rawBody,
      );
      const fetchMock = vi.fn();
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

      try {
        const res = await handleLinqWebhookPost(
          {
            request: new Request("http://localhost/api/linq/webhook", {
              method: "POST",
              headers: {
                "content-type": "application/json",
                "webhook-id": webhookId,
                "webhook-timestamp": String(nowSeconds),
                "webhook-signature": `v1,${sig}`,
              },
              body: rawBody,
            }),
          },
          { fetchFn: fetchMock as unknown as typeof fetch, nowSeconds },
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true, eventType });
        expect(fetchMock).not.toHaveBeenCalled();

        expect(infoSpy).toHaveBeenCalledTimes(1);
        const logged = JSON.stringify(infoSpy.mock.calls[0]);
        expect(logged).toContain(eventType);
        expect(logged).toContain("trace_active_123");
        expect(logged).not.toContain("+15550001111");
        expect(logged).not.toContain("Secret workout body");
        expect(logged).not.toContain(TEST_SECRET);
      } finally {
        infoSpy.mockRestore();
        vi.unstubAllEnvs();
      }
    },
  );

  it("acknowledges message.failed with 200, logs sanitized error code, and does not process or reply", async () => {
    const { handleLinqWebhookPost } = await import("@/routes/api/linq/webhook");
    const { computeStandardWebhookSignature } = await import("@/lib/linq-webhook");

    vi.stubEnv("LINQ_WEBHOOK_SECRET", TEST_SECRET);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const webhookId = "wh_failed_active_1";
    const rawBody = JSON.stringify({
      event_type: "message.failed",
      event_id: "evt_failed_active_1",
      trace_id: "trace_active_fail_456",
      data: {
        chat_id: "chat_active_2",
        from: "+15550002222",
        text: "Sensitive message",
        error_code: "CARRIER_REJECTED",
      },
    });
    const sig = computeStandardWebhookSignature(
      TEST_SECRET,
      webhookId,
      String(nowSeconds),
      rawBody,
    );
    const fetchMock = vi.fn();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      const res = await handleLinqWebhookPost(
        {
          request: new Request("http://localhost/api/linq/webhook", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "webhook-id": webhookId,
              "webhook-timestamp": String(nowSeconds),
              "webhook-signature": `v1,${sig}`,
            },
            body: rawBody,
          }),
        },
        { fetchFn: fetchMock as unknown as typeof fetch, nowSeconds },
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, eventType: "message.failed" });
      expect(fetchMock).not.toHaveBeenCalled();

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const logged = JSON.stringify(warnSpy.mock.calls[0]);
      expect(logged).toContain("message.failed");
      expect(logged).toContain("trace_active_fail_456");
      expect(logged).toContain("CARRIER_REJECTED");
      expect(logged).not.toContain("+15550002222");
      expect(logged).not.toContain("Sensitive message");
      expect(logged).not.toContain(TEST_SECRET);
    } finally {
      warnSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it.each(["message.sent", "message.delivered", "message.failed"] as const)(
    "returns 401 for %s with invalid webhook signature",
    async (eventType) => {
      const { handleLinqWebhookPost } = await import("@/routes/api/linq/webhook");
      vi.stubEnv("LINQ_WEBHOOK_SECRET", TEST_SECRET);
      const nowSeconds = Math.floor(Date.now() / 1000);

      try {
        const res = await handleLinqWebhookPost(
          {
            request: new Request("http://localhost/api/linq/webhook", {
              method: "POST",
              headers: {
                "content-type": "application/json",
                "webhook-id": "wh_bad_active_1",
                "webhook-timestamp": String(nowSeconds),
                "webhook-signature": "v1,bad-sig",
              },
              body: JSON.stringify({ event_type: eventType, event_id: "evt_bad_1" }),
            }),
          },
          { nowSeconds },
        );
        expect(res.status).toBe(401);
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
});
