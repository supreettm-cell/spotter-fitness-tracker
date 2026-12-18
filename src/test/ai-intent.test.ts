import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AiIntentSchema, classifyIntentWithGemini, stripEmptyFields } from "@/lib/ai-intent";
import { DEMO_SENDER_HASH, processSpotterTurn } from "@/lib/text-turns";
import { handleHealthGet } from "@/routes/api/health";

function createMockDb(existingTurns: Array<Record<string, unknown>> = []) {
  const insertedRows: Array<Record<string, unknown>> = [];

  const db = {
    from: (table: string) => {
      if (table === "chat_turns") {
        return {
          insert: async (row: Record<string, unknown>) => {
            insertedRows.push(row);
            return { error: null };
          },
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    gte: async () => ({ data: existingTurns, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    },
  } as unknown as SupabaseClient;

  return { db, insertedRows };
}

function mockGeminiResponse(payload: unknown) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      candidates: [
        {
          content: {
            parts: [{ text: JSON.stringify(payload) }],
          },
        },
      ],
    }),
  });
}

describe("AI fallback for natural texts (Gemini)", () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env["GEMINI_API_KEY"];

  beforeEach(() => {
    process.env["GEMINI_API_KEY"] = "test-gemini-key";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) {
      delete process.env["GEMINI_API_KEY"];
    } else {
      process.env["GEMINI_API_KEY"] = originalKey;
    }
    vi.restoreAllMocks();
  });

  it('"workout plan" gives a plan reply', async () => {
    globalThis.fetch = mockGeminiResponse({ intent: "plan", goal: "full body" });
    const { db } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "workout plan",
      db,
    });

    expect(res.reply).toContain("Full Body A:");
    expect(res.reply).toContain("Squat 3x8");
    expect(res.reply).toContain("Text your sets as you go.");
  });

  it("natural workout sentence saves a workout", async () => {
    globalThis.fetch = mockGeminiResponse({
      intent: "workout",
      exercise: "bench press",
      sets: 3,
      reps: 10,
      weight: 40,
      unit: "kg",
    });
    const { db, insertedRows } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "did 3 sets of bench, 10 reps, 40 kilos",
      db,
    });

    expect(res.saved).toBe(true);
    expect(res.parsed).toEqual({
      kind: "workout",
      exercise: "bench press",
      sets: 3,
      reps: 10,
      weight: 40,
      unit: "kg",
    });
    expect(insertedRows[0]?.["parsed"]).toEqual(res.parsed);
  });

  it("natural food sentence saves food with 30g protein", async () => {
    globalThis.fetch = mockGeminiResponse({
      intent: "food",
      name: "chicken biryani",
      quantity: 1,
      protein_grams: 30,
    });
    const { db, insertedRows } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "had chicken biryani for lunch, maybe 30g protein",
      db,
    });

    expect(res.saved).toBe(true);
    expect(res.parsed.kind).toBe("food");
    if (res.parsed.kind === "food") {
      expect(res.parsed.protein_grams).toBe(30);
    }
    expect(insertedRows[0]?.["parsed"]).toEqual(res.parsed);
  });

  it('"how much protein left" gives the PROTEIN reply', async () => {
    globalThis.fetch = mockGeminiResponse({
      intent: "query",
      query: "protein",
    });
    const { db } = createMockDb([
      {
        direction: "in",
        parsed: {
          kind: "food",
          items: [{ name: "chicken biryani", quantity: 1 }],
          protein_grams: 30,
        },
        created_at: new Date().toISOString(),
      },
    ]);

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "how much protein left",
      db,
    });

    expect(res.parsed).toEqual({ kind: "protein" });
    expect(res.reply).toContain("30");
    expect(res.reply).toContain("120g");
  });

  it("timeout falls back to HELP", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new DOMException("Aborted", "AbortError"));
    const { db } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "something completely ambiguous",
      db,
    });

    expect(res.parsed).toEqual({ kind: "unknown" });
    expect(res.reply).toContain("squat 3x8 50kg");
  });

  it("missing key skips AI", async () => {
    delete process.env["GEMINI_API_KEY"];
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy;
    const { db } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "workout plan",
      db,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.parsed).toEqual({ kind: "unknown" });
    expect(res.reply).toContain("squat 3x8 50kg");
  });

  it("strips null and empty string fields before zod validation", () => {
    const raw = {
      intent: "plan",
      goal: "full body",
      exercise: null,
      sets: null,
      reps: null,
      weight: null,
      unit: "",
      name: "",
      reply: null,
      extra_field: "ignored",
    };

    const sanitized = stripEmptyFields(raw);
    const parsed = AiIntentSchema.safeParse(sanitized);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({ intent: "plan", goal: "full body" });
    }
  });

  it("model 404 falls back to gemini-3.5-flash-lite", async () => {
    process.env["GEMINI_MODEL"] = "gemini-nonexistent";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: async () => ({ error: { status: "NOT_FOUND" } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ intent: "plan", goal: "full body" }) }],
              },
            },
          ],
        }),
      });
    globalThis.fetch = fetchMock;

    const result = await classifyIntentWithGemini("workout plan");
    expect(result).toEqual({ intent: "plan", goal: "full body" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("gemini-nonexistent");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("gemini-3.5-flash-lite");
    const headers = (fetchMock.mock.calls[0]?.[1] as RequestInit)?.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe("test-gemini-key");
    delete process.env["GEMINI_MODEL"];
  });

  it("long natural sentences go to AI first, short texts do not", async () => {
    const fetchMock = mockGeminiResponse({
      intent: "food",
      name: "chicken biryani",
      quantity: 1,
      protein_grams: 30,
    });
    globalThis.fetch = fetchMock;
    const { db } = createMockDb();

    await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "squat 3x8 50kg",
      db,
    });
    await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "chicken biryani 30p 700cal",
      db,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "had chicken biryani for lunch, maybe 30g protein",
      db,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("GET /api/health ai block has no secrets", async () => {
    process.env["GEMINI_API_KEY"] = "super-secret-gemini-key-123";
    const res = await handleHealthGet();
    const body = (await res.json()) as {
      ok: boolean;
      ai: {
        configured: boolean;
        model: string;
        lastStatus: number | null;
        lastError: string | null;
        lastSuccessAt: string | null;
      };
    };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.ai.configured).toBe(true);
    expect(typeof body.ai.model).toBe("string");
    expect(JSON.stringify(body)).not.toContain("super-secret-gemini-key-123");
  });

  it("questions do not log as food when AI returns unknown", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ intent: "unknown" }) }] } }],
      }),
    });
    const { db } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "how much protein in 2 eggs?",
      db,
    });

    expect(res.parsed).toEqual({ kind: "unknown" });
    expect(res.reply).toContain("squat 3x8 50kg");
  });

  it("503 UNAVAILABLE retries once with gemini-3.6-flash", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ error: { status: "UNAVAILABLE" } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ intent: "chat", reply: "Eat eggs and dal." }) }],
              },
            },
          ],
        }),
      });
    globalThis.fetch = fetchMock;
    const { db } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "how do I hit protein in hostel?",
      db,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("gemini-3.6-flash");
    expect(res.reply).toBe("Eat eggs and dal.");
  });

  it("AI food keeps macros and fills missing from lookup", async () => {
    globalThis.fetch = mockGeminiResponse({
      intent: "food",
      name: "biryani",
      quantity: 1,
      protein_grams: 30,
    });
    const { db } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "had biryani for lunch with 30g protein",
      db,
    });

    expect(res.parsed).toMatchObject({
      kind: "food",
      protein_grams: 30,
    });
    expect(res.reply).toContain("Logged food: biryani (30g protein,");
  });

  it("chat intent sends model reply (max 300 chars)", async () => {
    const longReply = "A".repeat(300);
    globalThis.fetch = mockGeminiResponse({
      intent: "chat",
      reply: longReply,
    });
    const { db } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "how do I hit protein in hostel",
      db,
    });

    expect(res.parsed).toEqual({ kind: "unknown" });
    expect(res.reply).toHaveLength(300);
  });

  it("plan intent saves parsed as { kind: 'plan', goal }", async () => {
    globalThis.fetch = mockGeminiResponse({
      intent: "plan",
      goal: "full body",
    });
    const { db, insertedRows } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "give me a full body plan",
      db,
    });

    expect(res.parsed).toEqual({ kind: "plan", goal: "full body" });
    expect(insertedRows[0]?.["parsed"]).toEqual({ kind: "plan", goal: "full body" });
  });
});
