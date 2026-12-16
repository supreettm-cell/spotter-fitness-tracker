import { beforeEach, describe, expect, it } from "vitest";
import { sanitizeDecimal, sanitizeWholeNumber } from "@/lib/number-input";
import { nextDayIndex, parseDays, STARTER_PLANS } from "@/lib/plans";
import { activatePlan, addWorkoutRows, deleteWorkouts, getActivePlan, listAllWorkouts, updatePlan, type Workout } from "@/lib/tracker-store";

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 10).toISOString();
const w = (id: string, name: string, created_at: string): Workout => ({ id, exercise_name: name, sets: 1, reps: 8, weight_kg: 50, created_at });

describe("workout plans", () => {
  beforeEach(() => localStorage.clear());

  it("offers Full Body (3 days), Upper/Lower (4 days) and Push Pull Legs (6 days) with 4 to 6 exercises a day", () => {
    expect(STARTER_PLANS.map((p) => [p.name, p.days.length])).toEqual([["Full Body", 3], ["Upper/Lower", 4], ["Push Pull Legs", 6]]);
    for (const plan of STARTER_PLANS) {
      for (const day of plan.days) {
        expect(day.exercises.length).toBeGreaterThanOrEqual(4);
        expect(day.exercises.length).toBeLessThanOrEqual(6);
      }
    }
  });

  it("highlights the day after the last one trained, wrapping to the first", () => {
    const days = STARTER_PLANS[0]?.days ?? [];
    const today = new Date(2026, 0, 10, 9);
    expect(nextDayIndex(days, [], today)).toBe(0);
    expect(nextDayIndex(days, [w("a", "Squat", at(2026, 1, 8)), w("b", "Bench press", at(2026, 1, 8))], today)).toBe(1);
    expect(nextDayIndex(days, [w("a", "Squat", at(2026, 1, 6)), w("c", "Leg press", at(2026, 1, 9)), w("d", "Push-up", at(2026, 1, 9))], today)).toBe(0);
  });

  it("drops malformed days and exercises from stored plans", () => {
    expect(parseDays([{ name: "A", exercises: [{ name: "Squat", sets: 3, reps: 8 }, { name: "Bad", sets: 0, reps: 8 }] }, "nope"])).toEqual([
      { name: "A", exercises: [{ name: "Squat", sets: 3, reps: 8 }] },
    ]);
  });

  it("keeps one active plan on the device and saves edits to it", async () => {
    const [first, second] = STARTER_PLANS;
    if (!first || !second) throw new Error("starter plans missing");
    await activatePlan("local", first);
    await activatePlan("local", second);
    const active = await getActivePlan("local");
    expect(active?.name).toBe("Upper/Lower");
    if (!active) throw new Error("no active plan");
    await updatePlan("local", active.id, { name: "My split", days: active.days.slice(0, 1) });
    expect(await getActivePlan("local")).toMatchObject({ id: active.id, name: "My split", days: [{ name: "Upper A" }] });
  });

  it("deletes a whole workout from the device", async () => {
    await addWorkoutRows("local", [
      { exercise_name: "Squat", sets: 1, reps: 8, weight_kg: 50, created_at: at(2026, 1, 8) },
      { exercise_name: "Lunge", sets: 1, reps: 8, weight_kg: 20, created_at: at(2026, 1, 8) },
      { exercise_name: "Squat", sets: 1, reps: 8, weight_kg: 55, created_at: at(2026, 1, 9) },
    ]);
    const rows = await listAllWorkouts("local");
    await deleteWorkouts("local", rows.filter((r) => r.created_at === at(2026, 1, 8)).map((r) => r.id));
    expect((await listAllWorkouts("local")).map((r) => r.weight_kg)).toEqual([55]);
  });
});

describe("number inputs", () => {
  it("strips leading zeros and non-numeric characters", () => {
    expect(sanitizeWholeNumber("007")).toBe("7");
    expect(sanitizeDecimal("012.50")).toBe("12.50");
    expect(sanitizeDecimal("0.5")).toBe("0.5");
    expect(sanitizeDecimal("4a0..5")).toBe("40.5");
  });
});
