import type { Meal, Workout, WorkoutRowInput } from "@/lib/tracker-store";

export const SPLITS = [
  { name: "Chest + Triceps", exercises: ["Bench press", "Incline dumbbell press", "Chest fly", "Push-up", "Tricep pushdown", "Skull crusher", "Dips"] },
  { name: "Back + Biceps", exercises: ["Deadlift", "Pull-up", "Barbell row", "Lat pulldown", "Seated cable row", "Bicep curl", "Hammer curl"] },
  { name: "Legs", exercises: ["Squat", "Leg press", "Romanian deadlift", "Lunge", "Leg extension", "Leg curl", "Calf raise"] },
] as const;

/** Local calendar day key, YYYY-MM-DD. */
export function dayKey(value: Date | string): string {
  const d = new Date(value);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

export function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

export type SetEntry = { rowId: string; exercise_name: string; weight_kg: number; reps: number };

/** One entry per set; an older row with sets = 3 becomes three sets. */
export function expandSets(rows: Workout[]): SetEntry[] {
  return rows.flatMap((row) =>
    Array.from({ length: Math.max(1, row.sets) }, () => ({
      rowId: row.id,
      exercise_name: row.exercise_name,
      weight_kg: Number(row.weight_kg),
      reps: row.reps,
    })),
  );
}

export function rowsOnDay(rows: Workout[], key: string, exercise?: string): Workout[] {
  return rows
    .filter((r) => dayKey(r.created_at) === key && (exercise === undefined || r.exercise_name === exercise))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** Most recent day before `beforeKey` with rows (optionally for one exercise). */
export function previousDayKey(rows: Workout[], beforeKey: string, exercise?: string): string | null {
  let best: string | null = null;
  for (const r of rows) {
    if (exercise !== undefined && r.exercise_name !== exercise) continue;
    const k = dayKey(r.created_at);
    if (k < beforeKey && (best === null || k > best)) best = k;
  }
  return best;
}

/** Builds sets = 1 rows copying the given sets onto `day`, in order. */
export function copySetsToDay(sets: SetEntry[], day: Date, now: Date = new Date()): WorkoutRowInput[] {
  const base = timestampForDay(day, now).getTime();
  return sets.map((s, i) => ({
    exercise_name: s.exercise_name,
    sets: 1,
    reps: s.reps,
    weight_kg: s.weight_kg,
    created_at: new Date(base + i * 1000).toISOString(),
  }));
}

/** Now for today; noon for other days so the row lands on that local day. */
export function timestampForDay(day: Date, now: Date = new Date()): Date {
  if (dayKey(day) === dayKey(now)) return now;
  const d = startOfDay(day);
  d.setHours(12);
  return d;
}

export function topWeightByDay(rows: Workout[], exercise: string): { day: string; weight: number }[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    if (r.exercise_name !== exercise) continue;
    const k = dayKey(r.created_at);
    map.set(k, Math.max(map.get(k) ?? 0, Number(r.weight_kg)));
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, weight]) => ({ day, weight }));
}

export function lastNDaysTotals(meals: Meal[], n: number, today: Date = new Date()) {
  const days = Array.from({ length: n }, (_, i) => dayKey(addDays(startOfDay(today), i - (n - 1))));
  return days.map((day) => {
    const list = meals.filter((m) => dayKey(m.created_at) === day);
    return {
      day,
      protein: list.reduce((s, m) => s + m.protein_grams, 0),
      calories: list.reduce((s, m) => s + (m.calories ?? 0), 0),
    };
  });
}
