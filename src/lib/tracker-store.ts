import { supabase } from "@/integrations/supabase/client";
import { startOfTodayISO } from "@/lib/day";
import { parseDays, type Plan, type PlanInput } from "@/lib/plans";

export type StorageMode = "cloud" | "local";
export type TrackerMode = StorageMode;

export type Workout = {
  id: string;
  exercise_name: string;
  sets: number;
  reps: number;
  weight_kg: number;
  created_at: string;
};

export type Meal = {
  id: string;
  meal_name: string;
  protein_grams: number;
  calories: number;
  created_at: string;
};

export type WorkoutInput = Pick<Workout, "exercise_name" | "sets" | "reps" | "weight_kg">;
export type MealInput = Pick<Meal, "meal_name" | "protein_grams"> & {
  calories?: number;
  created_at?: string;
};
export type WorkoutRowInput = WorkoutInput & { created_at: string };

const WORKOUTS_KEY = "spotter.local.workouts";
const MEALS_KEY = "spotter.local.meals";
const GOAL_KEY = "spotter.local.protein-goal";
const PLAN_KEY = "spotter.local.plan";
export const DEFAULT_PROTEIN_GOAL = 120;

function readRows<T>(key: string): T[] {
  try {
    const value = localStorage.getItem(key);
    if (!value) return [];
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeRows<T>(key: string, rows: T[]) {
  localStorage.setItem(key, JSON.stringify(rows));
}

export async function listTodayWorkouts(mode: StorageMode): Promise<Workout[]> {
  const today = startOfTodayISO();
  if (mode === "local") {
    return readRows<Workout>(WORKOUTS_KEY)
      .filter((workout) => workout.created_at >= today)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  const { data, error } = await supabase
    .from("workouts")
    .select("id, exercise_name, sets, reps, weight_kg, created_at")
    .gte("created_at", today)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function addWorkout(mode: StorageMode, input: WorkoutInput): Promise<void> {
  if (mode === "local") {
    const workout: Workout = {
      ...input,
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
    };
    writeRows(WORKOUTS_KEY, [workout, ...readRows<Workout>(WORKOUTS_KEY)]);
    return;
  }

  const { error } = await supabase.from("workouts").insert(input);
  if (error) throw error;
}

export async function deleteWorkout(mode: StorageMode, id: string): Promise<void> {
  if (mode === "local") {
    writeRows(
      WORKOUTS_KEY,
      readRows<Workout>(WORKOUTS_KEY).filter((workout) => workout.id !== id),
    );
    return;
  }

  const { error } = await supabase.from("workouts").delete().eq("id", id);
  if (error) throw error;
}

export async function listTodayMeals(mode: StorageMode): Promise<Meal[]> {
  const today = startOfTodayISO();
  if (mode === "local") {
    return readRows<Meal>(MEALS_KEY)
      .map((meal) => ({ ...meal, calories: meal.calories ?? 0 }))
      .filter((meal) => meal.created_at >= today)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  const { data, error } = await supabase
    .from("meals")
    .select("id, meal_name, protein_grams, calories, created_at")
    .gte("created_at", today)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function addMeal(mode: StorageMode, input: MealInput, createdAt?: string): Promise<void> {
  const effectiveCreatedAt = input.created_at ?? createdAt;
  if (mode === "local") {
    const meal: Meal = {
      ...input,
      calories: input.calories ?? 0,
      id: crypto.randomUUID(),
      created_at: effectiveCreatedAt ?? new Date().toISOString(),
    };
    writeRows(MEALS_KEY, [meal, ...readRows<Meal>(MEALS_KEY)]);
    return;
  }

  const row = {
    meal_name: input.meal_name,
    protein_grams: input.protein_grams,
    ...(input.calories !== undefined ? { calories: input.calories } : {}),
    ...(effectiveCreatedAt ? { created_at: effectiveCreatedAt } : {}),
  };
  const { error } = await supabase.from("meals").insert(row);
  if (error) throw error;
}

export async function deleteMeal(mode: StorageMode, id: string): Promise<void> {
  if (mode === "local") {
    writeRows(
      MEALS_KEY,
      readRows<Meal>(MEALS_KEY).filter((meal) => meal.id !== id),
    );
    return;
  }

  const { error } = await supabase.from("meals").delete().eq("id", id);
  if (error) throw error;
}

export async function getProteinGoal(mode: StorageMode): Promise<number> {
  if (mode === "local") {
    const value = Number(localStorage.getItem(GOAL_KEY));
    return Number.isInteger(value) && value > 0 ? value : DEFAULT_PROTEIN_GOAL;
  }

  const { data, error } = await supabase
    .from("user_settings")
    .select("daily_protein_goal")
    .maybeSingle();
  if (error) throw error;
  return data?.daily_protein_goal ?? DEFAULT_PROTEIN_GOAL;
}

export async function saveProteinGoal(
  mode: StorageMode,
  userId: string | undefined,
  goal: number,
): Promise<void> {
  if (mode === "local") {
    localStorage.setItem(GOAL_KEY, String(goal));
    return;
  }
  if (!userId) throw new Error("Your session is still starting. Please try again.");

  const { error } = await supabase
    .from("user_settings")
    .upsert({ user_id: userId, daily_protein_goal: goal }, { onConflict: "user_id" });
  if (error) throw error;
}

/** Every workout row, oldest first. */
export async function listAllWorkouts(mode: StorageMode): Promise<Workout[]> {
  if (mode === "local") {
    return readRows<Workout>(WORKOUTS_KEY).sort((a, b) => a.created_at.localeCompare(b.created_at));
  }
  const { data, error } = await supabase
    .from("workouts")
    .select("id, exercise_name, sets, reps, weight_kg, created_at")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data;
}

/** Inserts several workout rows with explicit timestamps (used for set logging and copies). */
export async function addWorkoutRows(
  mode: StorageMode,
  rows: WorkoutRowInput[],
  createdAt?: string,
): Promise<void> {
  if (rows.length === 0) return;
  const normalizedRows = createdAt
    ? rows.map((row) => ({ ...row, created_at: row.created_at ?? createdAt }))
    : rows;
  if (mode === "local") {
    const created = normalizedRows.map((row) => ({
      ...row,
      id: crypto.randomUUID(),
      created_at: row.created_at ?? new Date().toISOString(),
    }));
    writeRows(WORKOUTS_KEY, [...created, ...readRows<Workout>(WORKOUTS_KEY)]);
    return;
  }
  const cloudRows = normalizedRows.map((row) => ({
    exercise_name: row.exercise_name,
    sets: row.sets,
    reps: row.reps,
    weight_kg: row.weight_kg,
    ...(row.created_at ? { created_at: row.created_at } : {}),
  }));
  const { error } = await supabase.from("workouts").insert(cloudRows);
  if (error) throw error;
}

/** Meals logged since the given ISO timestamp, oldest first. */
export async function listMealsSince(mode: StorageMode, sinceISO: string): Promise<Meal[]> {
  if (mode === "local") {
    return readRows<Meal>(MEALS_KEY)
      .map((meal) => ({ ...meal, calories: meal.calories ?? 0 }))
      .filter((meal) => meal.created_at >= sinceISO)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  }
  const { data, error } = await supabase
    .from("meals")
    .select("id, meal_name, protein_grams, calories, created_at")
    .gte("created_at", sinceISO)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data;
}

/** Deletes several workout rows at once (a whole day's workout). */
export async function deleteWorkouts(mode: StorageMode, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  if (mode === "local") {
    const drop = new Set(ids);
    writeRows(
      WORKOUTS_KEY,
      readRows<Workout>(WORKOUTS_KEY).filter((workout) => !drop.has(workout.id)),
    );
    return;
  }
  const { error } = await supabase.from("workouts").delete().in("id", ids);
  if (error) throw error;
}

export async function getActivePlan(mode: StorageMode): Promise<Plan | null> {
  if (mode === "local") {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(PLAN_KEY) ?? "null");
      if (typeof parsed !== "object" || parsed === null) return null;
      const record = parsed as Record<string, unknown>;
      const id = record["id"];
      const name = record["name"];
      if (typeof id !== "string" || typeof name !== "string") return null;
      return { id, name, days: parseDays(record["days"]) };
    } catch {
      return null;
    }
  }
  const { data, error } = await supabase.from("user_plans").select("id, name, days").eq("is_active", true).maybeSingle();
  if (error) throw error;
  return data ? { id: data.id, name: data.name, days: parseDays(data.days) } : null;
}

/** Saves a plan as the user's one active plan. */
export async function activatePlan(mode: StorageMode, input: PlanInput): Promise<void> {
  if (mode === "local") {
    localStorage.setItem(PLAN_KEY, JSON.stringify({ id: crypto.randomUUID(), ...input }));
    return;
  }
  const { error } = await supabase.from("user_plans").insert({ name: input.name, days: input.days, is_active: true });
  if (error) throw error;
}

export async function updatePlan(mode: StorageMode, id: string, input: PlanInput): Promise<void> {
  if (mode === "local") {
    localStorage.setItem(PLAN_KEY, JSON.stringify({ id, ...input }));
    return;
  }
  const { error } = await supabase.from("user_plans").update({ name: input.name, days: input.days }).eq("id", id);
  if (error) throw error;
}
