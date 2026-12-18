import {
  addMeal,
  addWorkoutRows,
  deleteMeal,
  deleteWorkouts,
  listAllWorkouts,
  listMealsSince,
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

const FOOD_NUTRITION_TABLE: Array<{ pattern: RegExp; protein_grams: number; calories: number }> = [
  { pattern: /\bmasala\s+dosa\b/i, protein_grams: 6, calories: 380 },
  { pattern: /\bplain\s+dosa\b/i, protein_grams: 4, calories: 170 },
  { pattern: /\bidli\b/i, protein_grams: 2, calories: 60 },
  { pattern: /\bvada\b/i, protein_grams: 4, calories: 180 },
  { pattern: /\bpoha\b/i, protein_grams: 5, calories: 250 },
  { pattern: /\bupma\b/i, protein_grams: 6, calories: 250 },
  { pattern: /\brajma\s+rice\b/i, protein_grams: 14, calories: 420 },
  { pattern: /\bchole\b/i, protein_grams: 12, calories: 320 },
  { pattern: /\baloo\s+paratha\b/i, protein_grams: 6, calories: 300 },
  { pattern: /\bpaneer\s+sabzi\b/i, protein_grams: 16, calories: 320 },
  { pattern: /\bcurd\s+bowl\b/i, protein_grams: 8, calories: 140 },
  { pattern: /\bsambar\b/i, protein_grams: 5, calories: 130 },
  { pattern: /\bsoya\s+chunks?\b/i, protein_grams: 26, calories: 170 },
  { pattern: /\bpeanut\s+butter\b/i, protein_grams: 4, calories: 95 },
  { pattern: /\bbanana\s+shake\b/i, protein_grams: 9, calories: 260 },
  { pattern: /\bmaggi\b/i, protein_grams: 8, calories: 310 },
  { pattern: /\bsamosa\b/i, protein_grams: 4, calories: 260 },
  { pattern: /\bchicken\s+curry\b/i, protein_grams: 24, calories: 280 },
  { pattern: /\begg\s+bhurji\b/i, protein_grams: 14, calories: 220 },
  { pattern: /\bsprouts\b/i, protein_grams: 10, calories: 120 },
  { pattern: /\boats\b/i, protein_grams: 10, calories: 300 },
  { pattern: /\begg(s)?\b/i, protein_grams: 6, calories: 70 },
  { pattern: /\bdal\b/i, protein_grams: 9, calories: 150 },
  { pattern: /\brice\b/i, protein_grams: 4, calories: 200 },
  { pattern: /\b(chapati|roti)\b/i, protein_grams: 3, calories: 100 },
  { pattern: /\bpaneer\b/i, protein_grams: 18, calories: 265 },
  { pattern: /\bchicken\b/i, protein_grams: 27, calories: 165 },
  { pattern: /\bmilk\b/i, protein_grams: 8, calories: 120 },
  { pattern: /\bbanana\b/i, protein_grams: 1, calories: 105 },
  { pattern: /\bwhey\b/i, protein_grams: 24, calories: 120 },
];

export function lookupFoodNutrition(name: string): { protein_grams: number; calories: number } {
  for (const entry of FOOD_NUTRITION_TABLE) {
    if (entry.pattern.test(name)) {
      return { protein_grams: entry.protein_grams, calories: entry.calories };
    }
  }
  return { protein_grams: 0, calories: 0 };
}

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

interface SyncTurnItem {
  id: string;
  kind: "workout" | "food";
  parsed: SyncWorkoutParsed | SyncFoodParsed;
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
      await fetch("/api/text-sync/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, ids: [v.id] }),
      });
    } catch {
      return { syncedCount, invalidCode: false, failed: true };
    }
  }

  for (const item of items) {
    try {
      if (item.kind === "workout") {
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
            const scale = food.unit === "g" ? qty / 100 : qty;
            const base = lookupFoodNutrition(food.name);
            await addMeal(mode, {
              meal_name: qty > 1 && food.unit !== "g" ? `${qty} ${food.name}` : food.name,
              protein_grams: Math.round(base.protein_grams * scale),
              calories: Math.round(base.calories * scale),
              created_at: item.created_at,
            });
          }
        }
      }

      const ackRes = await fetch("/api/text-sync/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, ids: [item.id] }),
      });
      if (!ackRes.ok) {
        return { syncedCount, invalidCode: false, failed: true };
      }
      syncedCount += 1;
    } catch {
      return { syncedCount, invalidCode: false, failed: true };
    }
  }

  return { syncedCount, invalidCode: false };
}
