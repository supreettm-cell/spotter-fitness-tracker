import type { Workout } from "@/lib/tracker-store";
import { dayKey } from "@/lib/workout-log";

export type PlanExercise = { name: string; sets: number; reps: number };
export type PlanDay = { name: string; exercises: PlanExercise[] };
export type PlanInput = { name: string; days: PlanDay[] };
export type Plan = PlanInput & { id: string };

const ex = (name: string, sets: number, reps: number): PlanExercise => ({ name, sets, reps });

export const STARTER_PLANS: PlanInput[] = [
  {
    name: "Full Body",
    days: [
      { name: "Full Body A", exercises: [ex("Squat", 3, 8), ex("Bench press", 3, 8), ex("Barbell row", 3, 8), ex("Overhead press", 3, 10), ex("Bicep curl", 2, 12)] },
      { name: "Full Body B", exercises: [ex("Deadlift", 3, 5), ex("Incline dumbbell press", 3, 10), ex("Lat pulldown", 3, 10), ex("Lunge", 3, 10), ex("Tricep pushdown", 2, 12)] },
      { name: "Full Body C", exercises: [ex("Leg press", 3, 10), ex("Push-up", 3, 12), ex("Seated cable row", 3, 10), ex("Romanian deadlift", 3, 8), ex("Lateral raise", 3, 12)] },
    ],
  },
  {
    name: "Upper/Lower",
    days: [
      { name: "Upper A", exercises: [ex("Bench press", 4, 6), ex("Barbell row", 4, 6), ex("Overhead press", 3, 8), ex("Lat pulldown", 3, 10), ex("Bicep curl", 3, 12)] },
      { name: "Lower A", exercises: [ex("Squat", 4, 6), ex("Romanian deadlift", 3, 8), ex("Leg press", 3, 10), ex("Leg curl", 3, 12), ex("Calf raise", 3, 15)] },
      { name: "Upper B", exercises: [ex("Incline dumbbell press", 3, 10), ex("Pull-up", 3, 8), ex("Chest fly", 3, 12), ex("Seated cable row", 3, 10), ex("Tricep pushdown", 3, 12)] },
      { name: "Lower B", exercises: [ex("Deadlift", 3, 5), ex("Lunge", 3, 10), ex("Leg extension", 3, 12), ex("Leg curl", 3, 12), ex("Calf raise", 3, 15)] },
    ],
  },
  {
    name: "Push Pull Legs",
    days: [
      { name: "Push A", exercises: [ex("Bench press", 4, 6), ex("Overhead press", 3, 8), ex("Incline dumbbell press", 3, 10), ex("Lateral raise", 3, 12), ex("Tricep pushdown", 3, 12)] },
      { name: "Pull A", exercises: [ex("Deadlift", 3, 5), ex("Pull-up", 3, 8), ex("Barbell row", 3, 8), ex("Face pull", 3, 15), ex("Bicep curl", 3, 12)] },
      { name: "Legs A", exercises: [ex("Squat", 4, 6), ex("Romanian deadlift", 3, 8), ex("Leg press", 3, 10), ex("Leg curl", 3, 12), ex("Calf raise", 3, 15)] },
      { name: "Push B", exercises: [ex("Incline dumbbell press", 4, 8), ex("Dips", 3, 10), ex("Chest fly", 3, 12), ex("Lateral raise", 3, 15), ex("Skull crusher", 3, 12)] },
      { name: "Pull B", exercises: [ex("Lat pulldown", 4, 10), ex("Seated cable row", 3, 10), ex("Face pull", 3, 15), ex("Hammer curl", 3, 12)] },
      { name: "Legs B", exercises: [ex("Leg press", 4, 10), ex("Lunge", 3, 10), ex("Leg extension", 3, 12), ex("Leg curl", 3, 12), ex("Calf raise", 3, 15)] },
    ],
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the stored days list, dropping anything that is not a well-formed day or exercise. */
export function parseDays(value: unknown): PlanDay[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((day): PlanDay[] => {
    if (!isRecord(day)) return [];
    const name = day["name"];
    const list = day["exercises"];
    if (typeof name !== "string" || !Array.isArray(list)) return [];
    const exercises = list.flatMap((item): PlanExercise[] => {
      if (!isRecord(item)) return [];
      const exName = item["name"];
      const sets = Number(item["sets"]);
      const reps = Number(item["reps"]);
      if (typeof exName !== "string" || !Number.isInteger(sets) || !Number.isInteger(reps) || sets < 1 || reps < 1) return [];
      return [{ name: exName, sets, reps }];
    });
    return [{ name, exercises }];
  });
}

/**
 * The day to do next: the one after the plan day that best matches the most recent
 * workout logged before today. With no matching history it is the first day.
 */
export function nextDayIndex(days: PlanDay[], rows: Workout[], today: Date = new Date()): number {
  if (days.length === 0) return 0;
  const todayKey = dayKey(today);
  const byDay = new Map<string, Set<string>>();
  for (const row of rows) {
    const key = dayKey(row.created_at);
    if (key >= todayKey) continue;
    const names = byDay.get(key) ?? new Set<string>();
    names.add(row.exercise_name.toLowerCase());
    byDay.set(key, names);
  }
  const keys = [...byDay.keys()].sort().reverse();
  for (const key of keys) {
    const names = byDay.get(key);
    if (!names) continue;
    let best = -1;
    let bestScore = 0;
    days.forEach((day, index) => {
      const score = day.exercises.filter((e) => names.has(e.name.toLowerCase())).length;
      if (score > bestScore) {
        best = index;
        bestScore = score;
      }
    });
    if (best >= 0) return (best + 1) % days.length;
  }
  return 0;
}
