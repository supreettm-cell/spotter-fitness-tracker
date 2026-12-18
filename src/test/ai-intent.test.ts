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
      exercise: "Bench press",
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
      exercise: "Bench press",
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

  it("rule-based parser handles known texts without AI, unknown sentences go to AI", async () => {
    const fetchMock = mockGeminiResponse({
      intent: "chat",
      reply: "Have chicken and rice after leg day.",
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
      text: "what should I eat after my leg workout today?",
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

  it("503 UNAVAILABLE on primary falls back to the second model", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ error: { status: "UNAVAILABLE" } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      intent: "chat",
                      reply: "Try 3x8 goblet squats, 3x10 push-ups, and 3x10 rows.",
                    }),
                  },
                ],
              },
            },
          ],
        }),
      });
    globalThis.fetch = fetchMock;
    const { db } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "can you suggest a quick routine",
      db,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("gemini-3.6-flash");
    expect(res.parsed).toEqual({ kind: "unknown" });
    expect(res.reply).toContain("goblet squats");
  });

  it("natural questions do not log as food and get useful offline replies when AI is down", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ error: { status: "UNAVAILABLE" } }),
    });
    const { db } = createMockDb();

    const hostelRes = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "Wht should eat I'm a hostel student for high protein",
      db,
    });
    expect(hostelRes.parsed.kind).not.toBe("food");
    expect(hostelRes.reply).toContain("Hostel protein:");

    const dietTodayRes = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "Wht is the diet today",
      db,
    });
    expect(dietTodayRes.parsed).toEqual({ kind: "today" });
    expect(dietTodayRes.reply.toLowerCase()).toContain("today");
  });

  it("short structured food and workout logs still use rules", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;
    const { db } = createMockDb();

    const eggsRes = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "2 eggs 12p",
      db,
    });
    expect(eggsRes.parsed.kind).toBe("food");

    const squatRes = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "squat 3x8 60kg",
      db,
    });
    expect(squatRes.parsed).toMatchObject({
      kind: "workout",
      exercise: "Squat",
      sets: 3,
      reps: 8,
      weight: 60,
      unit: "kg",
    });

    const biryaniRes = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "chicken biryani 30p 700cal",
      db,
    });
    expect(biryaniRes.parsed).toMatchObject({
      kind: "food",
      protein_grams: 30,
      calories: 700,
    });

    expect(fetchMock).not.toHaveBeenCalled();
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
    expect(res.reply).toContain("Logged food:");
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
      text: "how do I hit protein in hostel?",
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

  it("macro regex overrides AI food macros when text specifies protein/calories", async () => {
    globalThis.fetch = mockGeminiResponse({
      intent: "food",
      name: "biryani",
      quantity: 1,
    });
    const { db } = createMockDb();

    const res = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "had biryani for lunch, maybe 30g protein",
      db,
    });

    expect(res.parsed).toMatchObject({
      kind: "food",
      protein_grams: 30,
    });
    expect(res.reply).toContain("30g protein");
  });

  it("natural workout sentences work in rule parser when AI is unavailable", async () => {
    delete process.env["GEMINI_API_KEY"];
    const { db } = createMockDb();

    const cases: Array<[string, Record<string, unknown>]> = [
      [
        "did 3 sets of bench, 10 reps, 40 kilos",
        { kind: "workout", exercise: "Bench press", sets: 3, reps: 10, weight: 40, unit: "kg" },
      ],
      [
        "bench 3 sets 10 reps 40 kg",
        { kind: "workout", exercise: "Bench press", sets: 3, reps: 10, weight: 40, unit: "kg" },
      ],
      [
        "3 sets of 10 squats at 60kg",
        { kind: "workout", exercise: "Squat", sets: 3, reps: 10, weight: 60, unit: "kg" },
      ],
      [
        "bench 40 kilos for 10",
        { kind: "workout", exercise: "Bench press", sets: 1, reps: 10, weight: 40, unit: "kg" },
      ],
      [
        "ohp 3 sets 8 reps 95 pounds",
        { kind: "workout", exercise: "Overhead press", sets: 3, reps: 8, weight: 95, unit: "lb" },
      ],
      [
        "rdl 3 sets 10 reps 80 kgs",
        { kind: "workout", exercise: "Romanian deadlift", sets: 3, reps: 10, weight: 80, unit: "kg" },
      ],
    ];

    for (const [text, expected] of cases) {
      const res = await processSpotterTurn({
        senderHash: DEMO_SENDER_HASH,
        text,
        db,
      });
      expect(res.parsed).toEqual(expected);
    }
  });

  it("built-in question tips reply when AI is unavailable", async () => {
    delete process.env["GEMINI_API_KEY"];
    const { db } = createMockDb();

    const cases: Array<[string, string]> = [
      ["how do I hit protein in hostel?", "Hostel protein: eggs"],
      ["how many sets and reps should I do?", "3-4 sets of 6-12 reps"],
      ["should I take rest days?", "1-2 rest days a week"],
      ["should I take creatine?", "Creatine monohydrate"],
      ["should I be bulking or cutting?", "Bulking:"],
    ];

    for (const [text, snippet] of cases) {
      const res = await processSpotterTurn({
        senderHash: DEMO_SENDER_HASH,
        text,
        db,
      });
      expect(res.parsed).toEqual({ kind: "unknown" });
      expect(res.reply).toContain(snippet);
    }
  });

  it("normalizes exercise names (squats, curls, pushups, dl, unknown) and LAST lookups", async () => {
    delete process.env["GEMINI_API_KEY"];
    const { db } = createMockDb();

    const workoutCases: Array<[string, string]> = [
      ["squats 3x8 60kg", "Squat"],
      ["curls 3x12 15kg", "Bicep curl"],
      ["pushups 3x15", "Push-up"],
      ["dl 3x5 100kg", "Deadlift"],
      ["farmer walk 3x30", "Farmer walk"],
    ];

    for (const [text, expectedExercise] of workoutCases) {
      const res = await processSpotterTurn({
        senderHash: DEMO_SENDER_HASH,
        text,
        db,
      });
      expect(res.parsed.kind).toBe("workout");
      if (res.parsed.kind === "workout") {
        expect(res.parsed.exercise).toBe(expectedExercise);
      }
      expect(res.reply).toContain(expectedExercise);
    }

    const lastRes = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "LAST squats",
      db,
    });
    expect(lastRes.parsed).toEqual({ kind: "last", exercise: "Squat" });
  });

  it("strips filler words and fuzzy matches typos against exercise library", async () => {
    delete process.env["GEMINI_API_KEY"];
    const { db } = createMockDb();

    const bugRes = await processSpotterTurn({
      senderHash: DEMO_SENDER_HASH,
      text: "did 1 set if incline chest press 10 reps 15kg",
      db,
    });
    expect(bugRes.parsed).toEqual({
      kind: "workout",
      exercise: "Incline bench press",
      sets: 1,
      reps: 10,
      weight: 15,
      unit: "kg",
    });

    const typoCases: Array<[string, string]> = [
      ["benchh 3x8 50kg", "Bench press"],
      ["sqaut 3x8 60kg", "Squat"],
      ["lat pull down 3x10 45kg", "Lat pulldown"],
      ["zercher carry 3x30", "Zercher carry"],
    ];

    for (const [text, expectedExercise] of typoCases) {
      const res = await processSpotterTurn({
        senderHash: DEMO_SENDER_HASH,
        text,
        db,
      });
      expect(res.parsed.kind).toBe("workout");
      if (res.parsed.kind === "workout") {
        expect(res.parsed.exercise).toBe(expectedExercise);
      }
    }
  });
});
