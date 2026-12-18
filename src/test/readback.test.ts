import { describe, expect, it } from "vitest";
import { parseSpotterText, HELP_TEXT } from "@/lib/text-parser";
import {
  buildLastReply,
  buildProteinReply,
  buildTodayReply,
  buildWeekReply,
  type ChatTurnRow,
} from "@/lib/text-readback";

describe("read-back text commands", () => {
  const now = new Date("2026-12-18T10:00:00.000Z"); // 15:30 IST on 2026-12-18

  const sampleTurns: ChatTurnRow[] = [
    {
      created_at: "2026-12-18T05:00:00.000Z", // 10:30 IST today
      parsed: { kind: "workout", exercise: "squat", sets: 3, reps: 8, weight: 50, unit: "kg" },
    },
    {
      created_at: "2026-12-18T06:00:00.000Z", // 11:30 IST today
      parsed: {
        kind: "food",
        items: [{ name: "chicken biryani", quantity: 1 }],
        protein_grams: 61,
        calories: 990,
      },
    },
    {
      created_at: "2026-12-17T10:00:00.000Z", // yesterday IST
      parsed: { kind: "workout", exercise: "bench", sets: 3, reps: 10, weight: 40, unit: "kg" },
    },
  ];

  it("parses TODAY, PROTEIN, LAST <exercise>, WEEK, and HELP", () => {
    expect(parseSpotterText("TODAY").parsed).toEqual({ kind: "today" });
    expect(parseSpotterText("PROTEIN").parsed).toEqual({ kind: "protein" });
    expect(parseSpotterText("LAST squat").parsed).toEqual({ kind: "last", exercise: "Squat" });
    expect(parseSpotterText("WEEK").parsed).toEqual({ kind: "week" });
    const help = parseSpotterText("HELP");
    expect(help.parsed).toEqual({ kind: "help" });
    expect(help.reply).toBe(HELP_TEXT);
    expect(help.reply.length).toBeLessThanOrEqual(320);
  });

  it("builds TODAY reply from IST turns", () => {
    const reply = buildTodayReply(sampleTurns, now);
    expect(reply).toContain("squat 3x8 @ 50kg");
    expect(reply).toContain("61/120g protein, 990 kcal");
    expect(reply).not.toContain("bench");
    expect(reply.length).toBeLessThanOrEqual(320);
  });

  it("builds PROTEIN reply vs 120g goal", () => {
    const reply = buildProteinReply(sampleTurns, now);
    expect(reply).toContain("61g of 120g protein today");
    expect(reply).toContain("59g to go");
    expect(reply.length).toBeLessThanOrEqual(320);
  });

  it("builds LAST reply with and without history", () => {
    const withHistory = buildLastReply(sampleTurns, "squat");
    expect(withHistory).toContain("Last squat: 3x8 @ 50kg");
    expect(withHistory).toContain("Try 52.5kg today");
    expect(withHistory.length).toBeLessThanOrEqual(320);

    const withoutHistory = buildLastReply(sampleTurns, "deadlift");
    expect(withoutHistory).toContain("No history for deadlift yet");
    expect(withoutHistory.length).toBeLessThanOrEqual(320);
  });

  it("builds WEEK reply for last 7 days", () => {
    const reply = buildWeekReply(sampleTurns, now);
    expect(reply).toContain("2 workouts");
    expect(reply).toContain("6 total sets");
    expect(reply.length).toBeLessThanOrEqual(320);
  });
});
