import { supabase } from "@/integrations/supabase/client";
import { startOfTodayISO } from "@/lib/day";

export type StorageMode = "cloud" | "local";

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
  created_at: string;
};

export type WorkoutInput = Pick<Workout, "exercise_name" | "sets" | "reps" | "weight_kg">;
export type MealInput = Pick<Meal, "meal_name" | "protein_grams">;

const WORKOUTS_KEY = "spotter.local.workouts";
const MEALS_KEY = "spotter.local.meals";
const GOAL_KEY = "spotter.local.protein-goal";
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
      .filter((meal) => meal.created_at >= today)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  const { data, error } = await supabase
    .from("meals")
    .select("id, meal_name, protein_grams, created_at")
    .gte("created_at", today)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function addMeal(mode: StorageMode, input: MealInput): Promise<void> {
  if (mode === "local") {
    const meal: Meal = {
      ...input,
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
    };
    writeRows(MEALS_KEY, [meal, ...readRows<Meal>(MEALS_KEY)]);
    return;
  }

  const { error } = await supabase.from("meals").insert(input);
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

  const { data, error } = await supabase.from("user_settings").select("daily_protein_goal").maybeSingle();
  if (error) throw error;
  return data?.daily_protein_goal ?? DEFAULT_PROTEIN_GOAL;
}

export async function saveProteinGoal(mode: StorageMode, userId: string | undefined, goal: number): Promise<void> {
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
