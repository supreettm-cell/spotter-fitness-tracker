import { describe, expect, it } from "vitest";
import { parseSpotterText, SANITY_LIMIT_REPLY } from "@/lib/text-parser";
import { buildProteinReply, buildTodayReply } from "@/lib/text-readback";
import { lookupFoodNutrition } from "@/lib/text-sync";
import { hashDemoSender, processSpotterTurn, withTurnDeadline } from "@/lib/text-turns";

describe("stress-test fixes", () => {
  it("withTurnDeadline returns fallback when work exceeds deadline", async () => {
    const slow = new Promise<string>((resolve) => setTimeout(() => resolve("late"), 200));
    const res = await withTurnDeadline(slow, () => "fallback", 10);
    expect(res).toBe("fallback");
  });

  it("DELETE LAST bench voids the most recent Bench press turn", async () => {
    const nowIso = new Date().toISOString();
    const turns: Array<Record<string, unknown>> = [
      {
        id: "t1",
        sender_hash: "u_demo_1",
        direction: "in",
        parsed: {
          kind: "workout",
          exercise: "Bench press",
          sets: 3,
          reps: 8,
          weight: 40,
          unit: "kg",
        },
        created_at: nowIso,
      },
    ];
    const db = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              gte: () => ({
                order: () => ({
                  limit: async () => ({ data: turns, error: null }),
                }),
              }),
            }),
          }),
        }),
        update: (patch: Record<string, unknown>) => ({
          eq: async (_col: string, id: string) => {
            const target = turns.find((t) => t["id"] === id);
            if (target) Object.assign(target, patch);
            return { error: null };
          },
        }),
        insert: async () => ({ error: null }),
      }),
    } as unknown as Parameters<typeof processSpotterTurn>[0]["db"];

    const res = await processSpotterTurn({
      senderHash: "u_demo_1",
      text: "DELETE LAST bench",
      db,
    });
    expect(res.reply).toBe("Removed: Bench press 3x8 @ 40kg.");
    expect((turns[0]?.["parsed"] as { voided?: boolean })?.voided).toBe(true);
  });

  it("hashDemoSender isolates different demoIds", () => {
    const a = hashDemoSender("browser-a");
    const b = hashDemoSender("browser-b");
    expect(a).toMatch(/^u_demo_[0-9a-f]{16}$/);
    expect(b).toMatch(/^u_demo_[0-9a-f]{16}$/);
    expect(a).not.toBe(b);
  });

  it("enforces workout sanity limits", () => {
    for (const bad of ["squat 0x8 50kg", "squat 25x8 50kg", "squat 3x150 50kg", "squat 3x8 600kg"]) {
      const res = parseSpotterText(bad);
      expect(res.parsed.kind).toBe("unknown");
      expect(res.reply).toBe(SANITY_LIMIT_REPLY);
    }
  });

  it("routes plan questions to starter plan even when AI is unavailable", async () => {
    delete process.env["GEMINI_API_KEY"];
    const db = {
      from: () => ({ insert: async () => ({ error: null }) }),
    } as unknown as Parameters<typeof processSpotterTurn>[0]["db"];

    for (const q of ["what should I train today", "what's next", "next workout"]) {
      const res = await processSpotterTurn({ senderHash: "u_demo_1", text: q, db });
      expect(res.reply).toContain("Text your sets as you go");
    }
  });

  it("scales food by grams and strips ate/had/eaten", () => {
    const res = parseSpotterText("ate 200g chicken breast");
    expect(res.parsed.kind).toBe("food");
    if (res.parsed.kind === "food") {
      expect(res.parsed.items[0]).toEqual({ name: "chicken breast", quantity: 200, unit: "g" });
    }
    expect(res.reply).toContain("(54g protein, 330 kcal).");

    const whey = parseSpotterText("1 scoop whey");
    expect(whey.parsed.kind).toBe("food");
    if (whey.parsed.kind === "food") {
      expect(whey.parsed.items[0]).toEqual({ name: "whey", quantity: 1, unit: "scoop" });
    }
  });

  it("includes common Indian foods in lookup", () => {
    expect(lookupFoodNutrition("masala dosa").calories).toBeGreaterThan(0);
    expect(lookupFoodNutrition("idli").protein_grams).toBeGreaterThan(0);
    expect(lookupFoodNutrition("soya chunks").protein_grams).toBe(26);
    expect(lookupFoodNutrition("egg bhurji").protein_grams).toBe(14);
    expect(lookupFoodNutrition("roti").calories).toBe(100);
  });

  it("parses multiple weights on a workout", () => {
    const res = parseSpotterText("bench 3x8 40kg 45kg 50kg");
    expect(res.parsed).toMatchObject({
      kind: "workout",
      exercise: "Bench press",
      sets: 3,
      reps: 8,
      weight: 40,
      unit: "kg",
      weights: [40, 45, 50],
    });
  });

  it("parses time and distance as cardio", () => {
    const plank = parseSpotterText("plank 60 sec");
    expect(plank.parsed).toEqual({ kind: "cardio", activity: "plank", duration_sec: 60 });
    expect(plank.reply).toBe("Logged plank: 60 s.");

    const run = parseSpotterText("ran 5km");
    expect(run.parsed).toEqual({ kind: "cardio", activity: "run", distance_km: 5 });
    expect(run.reply).toBe("Logged run: 5 km.");
  });

  it("buildTodayReply groups by exercise in order done and caps at 320 chars", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    const turns = [
      {
        created_at: "2026-12-18T10:03:00Z",
        parsed: { kind: "workout" as const, exercise: "Bench press", sets: 3, reps: 8, weight: 40, unit: "kg" as const },
      },
      {
        created_at: "2026-12-18T10:02:00Z",
        parsed: { kind: "workout" as const, exercise: "Squat", sets: 3, reps: 5, weight: 80, unit: "kg" as const },
      },
      {
        created_at: "2026-12-18T10:01:00Z",
        parsed: { kind: "workout" as const, exercise: "Squat", sets: 3, reps: 8, weight: 50, unit: "kg" as const },
      },
    ];
    const reply = buildTodayReply(turns, now);
    expect(reply).toBe("Today: Squat 3x8 @ 50kg, 3x5 @ 80kg. Bench press 3x8 @ 40kg. Food: 0/120g protein, 0 kcal.");
  });

  it("TODAY and PROTEIN after ate 200g chicken breast show 54g, and negative weight is rejected", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    const chicken = parseSpotterText("ate 200g chicken breast");
    const turns = [
      {
        created_at: "2026-12-18T11:00:00Z",
        parsed: chicken.parsed,
      },
    ];
    expect(buildTodayReply(turns, now)).toContain("54/120g protein, 330 kcal");
    expect(buildProteinReply(turns, now)).toContain("54g");

    const neg = parseSpotterText("squat 3x8 -50kg");
    expect(neg.parsed.kind).toBe("unknown");
    expect(neg.reply).toBe(SANITY_LIMIT_REPLY);
  });

  it("handles ml/l units, food cap, aliases, STOP, GOAL, parser gaps, and steps", () => {
    const milk = parseSpotterText("200 ml milk");
    expect(milk.reply).toContain("7g protein, 120 kcal");

    const huge = parseSpotterText("2000g chicken breast");
    expect(huge.parsed.kind).toBe("unknown");
    expect(huge.reply).toContain("That looks off");

    expect(parseSpotterText("pullups 3x8").parsed).toMatchObject({ exercise: "Pull-up" });
    expect(parseSpotterText("db curl 3x10 12kg").parsed).toMatchObject({ exercise: "Dumbbell curl" });

    const dips = parseSpotterText("dips 3x10 bodyweight");
    expect(dips.parsed).toMatchObject({ exercise: "Dips", weight: 0 });
    expect(dips.reply).toContain("@ BW");

    expect(parseSpotterText("STOP").reply).toBe(
      "You're unsubscribed from Spotter. Text START to come back.",
    );
    expect(parseSpotterText("GOAL 150").reply).toBe("Daily protein goal set to 150g.");

    expect(parseSpotterText("squat 50kg 3x8").parsed).toMatchObject({
      kind: "workout",
      exercise: "Squat",
      sets: 3,
      reps: 8,
      weight: 50,
    });
    expect(parseSpotterText("squat 3*8 50kg").parsed).toMatchObject({
      kind: "workout",
      exercise: "Squat",
      sets: 3,
      reps: 8,
    });
    expect(parseSpotterText("bicep curls 3 sets of 12 10kg").parsed).toMatchObject({
      kind: "workout",
      exercise: "Bicep curl",
      sets: 3,
      reps: 12,
      weight: 10,
    });
    expect(parseSpotterText("squat 3x8 60kg, bench 3x8 40kg").parsed.kind).toBe("multi_workout");

    expect(parseSpotterText("did legs today").reply).toBe(
      "Nice! Text your sets like squat 3x8 60kg so I can track them.",
    );
    expect(parseSpotterText("leg day done").reply).toBe(
      "Nice! Text your sets like squat 3x8 60kg so I can track them.",
    );
    expect(parseSpotterText("walked 10000 steps").reply).toBe("Logged 10000 steps.");
  });
});
