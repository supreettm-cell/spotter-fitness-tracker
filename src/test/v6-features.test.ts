import { describe, expect, it, beforeEach } from "vitest";
import { ALL_EXERCISES } from "@/lib/exercises";
import { parseDays, STARTER_PLANS, type PlanInput } from "@/lib/plans";
import { activatePlan, getActivePlan } from "@/lib/tracker-store";
import {
  clearActiveWorkoutSession,
  getActiveWorkoutSession,
  markExerciseDoneInSession,
  saveActiveWorkoutSession,
} from "@/lib/workout-session";

describe("active workout session persistence", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("persists session across tab switches and keys by user id or guest", () => {
    saveActiveWorkoutSession(
      {
        planId: "plan-1",
        planName: "Push Pull Legs",
        dayIndex: 0,
        dayName: "Push A",
        startedAt: "2026-12-18T10:00:00.000Z",
        exercisesDone: [],
      },
      "user-123",
    );

    expect(getActiveWorkoutSession("guest")).toBeNull();
    const restored = getActiveWorkoutSession("user-123");
    expect(restored).not.toBeNull();
    expect(restored?.planId).toBe("plan-1");
    expect(restored?.dayIndex).toBe(0);
    expect(restored?.dayName).toBe("Push A");

    const updated = markExerciseDoneInSession("Bench press", "user-123");
    expect(updated?.exercisesDone).toEqual(["Bench press"]);

    clearActiveWorkoutSession("user-123");
    expect(getActiveWorkoutSession("user-123")).toBeNull();
  });
});

describe("exercise library", () => {
  it("contains every exercise used in starter plans", () => {
    const librarySet = new Set(ALL_EXERCISES);
    for (const plan of STARTER_PLANS) {
      for (const day of plan.days) {
        for (const exercise of day.exercises) {
          expect(librarySet.has(exercise.name)).toBe(true);
        }
      }
    }
  });
});

describe("custom plans", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("creates and saves a custom plan with valid days for parseDays", async () => {
    const customPlan: PlanInput = {
      name: "My Custom Split",
      days: [
        {
          name: "Chest + Triceps",
          exercises: [
            { name: "Bench press", sets: 4, reps: 8 },
            { name: "Tricep pushdown", sets: 3, reps: 12 },
          ],
        },
        {
          name: "Back + Biceps",
          exercises: [
            { name: "Lat pulldown", sets: 4, reps: 10 },
            { name: "Bicep curl", sets: 3, reps: 12 },
          ],
        },
      ],
    };

    await activatePlan("local", customPlan);
    const active = await getActivePlan("local");
    expect(active).not.toBeNull();
    expect(active?.name).toBe("My Custom Split");
    const parsed = parseDays(active?.days);
    expect(parsed).toEqual(customPlan.days);
  });
});
