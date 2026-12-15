import { describe, expect, it } from "vitest";
import type { Meal, Workout } from "@/lib/tracker-store";
import { copySetsToDay, dayKey, expandSets, lastNDaysTotals, previousDayKey, topWeightByDay } from "@/lib/workout-log";

const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h).toISOString();
const w = (id: string, name: string, sets: number, reps: number, kg: number, created_at: string): Workout => ({ id, exercise_name: name, sets, reps, weight_kg: kg, created_at });

describe("workout logging rules", () => {
  it("shows an older row with sets > 1 as that many sets", () => {
    expect(expandSets([w("a", "Squat", 3, 5, 100, at(2026, 1, 1))])).toHaveLength(3);
  });

  it("finds the most recent earlier day with sets, optionally per exercise", () => {
    const rows = [w("a", "Squat", 1, 5, 100, at(2026, 1, 1)), w("b", "Bench press", 1, 5, 60, at(2026, 1, 3)), w("c", "Squat", 1, 5, 105, at(2026, 1, 5))];
    expect(previousDayKey(rows, "2026-01-05")).toBe("2026-01-03");
    expect(previousDayKey(rows, "2026-01-05", "Squat")).toBe("2026-01-01");
    expect(previousDayKey(rows, "2026-01-01")).toBeNull();
  });

  it("copies every set as its own sets = 1 row on the target day", () => {
    const rows = copySetsToDay(expandSets([w("a", "Squat", 2, 5, 100, at(2026, 1, 1))]), new Date(2026, 0, 4), new Date(2026, 0, 10));
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.sets === 1 && dayKey(r.created_at) === "2026-01-04")).toBe(true);
  });

  it("charts the top weight per day for one exercise", () => {
    const rows = [w("a", "Squat", 1, 5, 100, at(2026, 1, 1)), w("b", "Squat", 1, 3, 110, at(2026, 1, 1, 11)), w("c", "Squat", 1, 5, 105, at(2026, 1, 2))];
    expect(topWeightByDay(rows, "Squat")).toEqual([{ day: "2026-01-01", weight: 110 }, { day: "2026-01-02", weight: 105 }]);
  });

  it("totals protein and calories for each of the last 7 days", () => {
    const meals: Meal[] = [{ id: "m", meal_name: "Eggs", protein_grams: 20, calories: 300, created_at: at(2026, 1, 7) }];
    const totals = lastNDaysTotals(meals, 7, new Date(2026, 0, 7));
    expect(totals).toHaveLength(7);
    expect(totals[6]).toEqual({ day: "2026-01-07", protein: 20, calories: 300 });
    expect(totals[0]?.protein).toBe(0);
  });
});
