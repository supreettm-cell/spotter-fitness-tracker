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

/** Rough calories for a mixed meal when only its protein is known (about 20 kcal per gram of protein). */
export function estimateCaloriesFromProtein(proteinGrams: number): number {
  return Math.min(MAX_FOOD_CALORIES, Math.round((Math.max(0, proteinGrams) * 20) / 10) * 10);
}

export const MAX_FOOD_PROTEIN = 150;
export const MAX_FOOD_CALORIES = 3000;

export function computeFoodItemNutrition(item: {
  name: string;
  quantity: number;
  unit?: string;
}): { protein_grams: number; calories: number } {
  const qty = Math.max(0, item.quantity || 1);
  const unit = item.unit?.toLowerCase();
  let scale = qty;
  if (unit === "g" || unit === "ml") {
    scale = qty / 100;
  } else if (unit === "kg" || unit === "l") {
    scale = qty * 10;
  }

  if ((unit === "ml" || unit === "l") && /\bmilk\b/i.test(item.name)) {
    return {
      protein_grams: Math.round(3.3 * scale),
      calories: Math.round(60 * scale),
    };
  }

  const base = lookupFoodNutrition(item.name);
  return {
    protein_grams: Math.round(base.protein_grams * scale),
    calories: Math.round(base.calories * scale),
  };
}

export function computeFoodTotals(
  items: Array<{ name: string; quantity: number; unit?: string }>,
  explicitProtein?: number,
  explicitCalories?: number,
): { protein_grams: number; calories: number } {
  const summed = items.reduce(
    (acc, item) => {
      const n = computeFoodItemNutrition(item);
      return {
        protein_grams: acc.protein_grams + n.protein_grams,
        calories: acc.calories + n.calories,
      };
    },
    { protein_grams: 0, calories: 0 },
  );
  return {
    protein_grams: explicitProtein ?? summed.protein_grams,
    calories: explicitCalories ?? summed.calories,
  };
}
