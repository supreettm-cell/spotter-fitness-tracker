import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEMO_SENDER_HASH, processSpotterTurn } from "@/lib/text-turns";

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
    expect(insertedRows[0]?.parsed).toEqual(res.parsed);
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
    expect(insertedRows[0]?.parsed).toEqual(res.parsed);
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
});
