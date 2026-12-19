import {
  addMeal,
  addWorkoutRows,
  deleteMeal,
  deleteWorkouts,
  listAllWorkouts,
  listMealsSince,
  saveProteinGoal,
  type TrackerMode,
} from "@/lib/tracker-store";

export const LINK_CODE_STORAGE_KEY = "spotter:text-link-code";

export function getSavedLinkCode(): string | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(LINK_CODE_STORAGE_KEY)?.trim().toUpperCase();
  return raw && /^[A-Z2-9]{6}$/.test(raw) ? raw : null;
}

export function saveLinkCode(code: string): string {
  const normalized = code.trim().toUpperCase();
  if (typeof window !== "undefined") {
    window.localStorage.setItem(LINK_CODE_STORAGE_KEY, normalized);
  }
  return normalized;
}

export function clearSavedLinkCode(): void {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(LINK_CODE_STORAGE_KEY);
  }
}

import { computeFoodItemNutrition, lookupFoodNutrition } from "@/lib/nutrition";
export { lookupFoodNutrition };

interface SyncWorkoutParsed {
  kind: "workout";
  exercise: string;
  sets: number;
  reps: number;
  weight: number | null;
  unit: "kg" | "lb" | null;
}

interface SyncFoodParsed {
  kind: "food";
  items: Array<{ name: string; quantity: number; unit?: string }>;
  protein_grams?: number;
  calories?: number;
}

interface SyncGoalParsed {
  kind: "goal";
  grams: number;
}

interface SyncTurnItem {
  id: string;
  kind: "workout" | "food" | "goal";
  parsed: SyncWorkoutParsed | SyncFoodParsed | SyncGoalParsed;
  created_at: string;
}

let inFlightSync: Promise<{ syncedCount: number; invalidCode: boolean; failed?: boolean }> | null =
  null;

export function syncTextedItems(
  mode: TrackerMode,
  code: string,
): Promise<{ syncedCount: number; invalidCode: boolean; failed?: boolean }> {
  if (inFlightSync) {
    return inFlightSync;
  }
  inFlightSync = runSyncTextedItems(mode, code).finally(() => {
    inFlightSync = null;
  });
  return inFlightSync;
}

async function runSyncTextedItems(
  mode: TrackerMode,
  code: string,
): Promise<{ syncedCount: number; invalidCode: boolean; failed?: boolean }> {
  const res = await fetch(`/api/text-sync?code=${encodeURIComponent(code)}`);
  if (res.status === 404) {
    return { syncedCount: 0, invalidCode: true };
  }
  if (!res.ok) {
    return { syncedCount: 0, invalidCode: false, failed: true };
  }

  const data = (await res.json()) as { items?: SyncTurnItem[]; voided?: SyncTurnItem[] };
  const items = Array.isArray(data.items) ? data.items : [];
  const voided = Array.isArray(data.voided) ? data.voided : [];
  if (items.length === 0 && voided.length === 0) {
    return { syncedCount: 0, invalidCode: false };
  }

  let syncedCount = 0;

  const voidedDone: string[] = [];
  let voidedFailed = false;
  for (const v of voided) {
    try {
      if (v.kind === "workout") {
        const p = v.parsed as SyncWorkoutParsed;
        const rawWeight = p.weight ?? 0;
        const weightKg =
          p.unit === "lb" ? Math.round(rawWeight * 0.453592 * 10) / 10 : rawWeight;
        const reps = Math.max(1, p.reps || 1);
        const exerciseName = p.exercise || "Workout";
        const allWorkouts = await listAllWorkouts(mode);
        const matchingIds = allWorkouts
          .filter(
            (w) =>
              w.created_at === v.created_at &&
              w.exercise_name === exerciseName &&
              w.reps === reps &&
              w.weight_kg === Math.max(0, weightKg),
          )
          .map((w) => w.id);
        if (matchingIds.length > 0) {
          await deleteWorkouts(mode, matchingIds);
        }
      } else if (v.kind === "food") {
        const meals = await listMealsSince(mode, v.created_at);
        for (const m of meals) {
          if (m.created_at === v.created_at) {
            await deleteMeal(mode, m.id);
          }
        }
      }
      voidedDone.push(v.id);
    } catch {
      voidedFailed = true;
    }
  }
  if (voidedDone.length > 0) {
    await fetch("/api/text-sync/ack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, ids: voidedDone }),
    }).catch(() => undefined);
  }

  const addedIds: string[] = [];
  let anyFailed = false;
  for (const item of items) {
    try {
      if (item.kind === "goal") {
        const p = item.parsed as SyncGoalParsed;
        if (typeof p.grams === "number" && p.grams > 0) {
          await saveProteinGoal(mode, p.grams);
        }
      } else if (item.kind === "workout") {
        const p = item.parsed as SyncWorkoutParsed;
        const rawWeight = p.weight ?? 0;
        const weightKg =
          p.unit === "lb" ? Math.round(rawWeight * 0.453592 * 10) / 10 : rawWeight;
        const setCount = Math.max(1, p.sets || 1);
        const reps = Math.max(1, p.reps || 1);
        const rows = Array.from({ length: setCount }, () => ({
          exercise_name: p.exercise || "Workout",
          sets: 1,
          reps,
          weight_kg: Math.max(0, weightKg),
          created_at: item.created_at,
        }));
        await addWorkoutRows(mode, rows, item.created_at);
      } else if (item.kind === "food") {
        const p = item.parsed as SyncFoodParsed;
        const hasExplicitMacros = p.protein_grams !== undefined || p.calories !== undefined;
        if (hasExplicitMacros) {
          const mealName = (p.items ?? [])
            .map((food) => {
              const qty = Math.max(1, food.quantity || 1);
              return qty > 1 ? `${qty} ${food.name}` : food.name;
            })
            .join(", ");
          await addMeal(mode, {
            meal_name: mealName || "Meal",
            protein_grams: p.protein_grams ?? 0,
            calories: p.calories ?? 0,
            created_at: item.created_at,
          });
        } else {
          for (const food of p.items ?? []) {
            const qty = Math.max(1, food.quantity || 1);
            const nutrition = computeFoodItemNutrition(food);
            await addMeal(mode, {
              meal_name: qty > 1 && food.unit !== "g" ? `${qty} ${food.name}` : food.name,
              protein_grams: nutrition.protein_grams,
              calories: nutrition.calories,
              created_at: item.created_at,
            });
          }
        }
      }

      addedIds.push(item.id);
    } catch {
      // Skip this one and keep going; it stays unsynced and is retried next load.
      anyFailed = true;
    }
  }

  // One ack for the whole batch: acking per item hit the 20/min ack rate limit
  // whenever more than 20 texted items were waiting.
  if (addedIds.length > 0) {
    try {
      const ackRes = await fetch("/api/text-sync/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, ids: addedIds }),
      });
      if (!ackRes.ok) anyFailed = true;
    } catch {
      anyFailed = true;
    }
  }
  syncedCount += addedIds.length;

  return {
    syncedCount,
    invalidCode: false,
    ...(anyFailed || voidedFailed ? { failed: true } : {}),
  };
}
