import { lookupFoodNutrition } from "@/lib/text-sync";

export type ParsedMessage =
  | { kind: "start" }
  | { kind: "link" }
  | { kind: "today" }
  | { kind: "protein" }
  | { kind: "last"; exercise: string }
  | { kind: "week" }
  | { kind: "help" }
  | {
      kind: "workout";
      exercise: string;
      sets: number;
      reps: number;
      weight: number | null;
      unit: "kg" | "lb" | null;
    }
  | {
      kind: "food";
      items: Array<{ name: string; quantity: number; unit?: string }>;
      protein_grams?: number | undefined;
      calories?: number | undefined;
    }
  | { kind: "plan"; goal: string }
  | { kind: "unknown" };

export interface ParseResult {
  parsed: ParsedMessage;
  reply: string;
}

export const HELP_TEXT =
  "Commands: TODAY (today's log), PROTEIN (vs 120g), LAST squat (last set), WEEK (7-day summary), LINK (app code). Or text: squat 3x8 50kg / 2 eggs 12p.";

export const HELP_SHORT =
  "Text sets (squat 3x8 50kg), food (2 eggs 12p), or TODAY, PROTEIN, LAST squat, WEEK, LINK, HELP.";

const HELP_EXAMPLES =
  'Try a workout like "squat 3x8 50kg" or food like "2 eggs and dal".';

const WORKOUT_RE =
  /^([a-zA-Z][a-zA-Z0-9\s-]{1,40}?)\s+(\d+)\s*[xX×]\s*(\d+)(?:\s*(?:@|at)?\s*(\d+(?:\.\d+)?)\s*(kg|kgs|lb|lbs)?)?$/i;

const SINGLE_SET_WEIGHT_X_REPS_RE =
  /^([a-zA-Z][a-zA-Z0-9\s-]{1,40}?)\s+(?:@|at)?\s*(\d+(?:\.\d+)?)\s*(kg|kgs|lb|lbs)?\s*[xX×]\s*(\d+)$/i;

const SINGLE_SET_REPS_RE =
  /^([a-zA-Z][a-zA-Z0-9\s-]{1,40}?)\s+(\d+)\s*reps?(?:\s*(?:@|at)?\s*(\d+(?:\.\d+)?)\s*(kg|kgs|lb|lbs)?)?$/i;

const FOOD_WORDS_RE =
  /\b(eggs?|dal|rice|chicken|paneer|tofu|oats|oatmeal|milk|yogurt|shake|banana|apple|bread|roti|chapati|fish|beef|pork|turkey|salad|soup|beans|lentils|whey|protein|cheese|nuts|almonds)\b/i;

const FOOD_ITEM_RE = /^(\d+(?:\.\d+)?)\s*(?:(g|kg|ml|l|oz|cup|cups|tbsp|tsp|scoop|scoops|bowl|bowls|slice|slices|piece|pieces)\s+)?(.+)$/i;

function normalizeUnit(raw: string | undefined): "kg" | "lb" | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower.startsWith("kg")) return "kg";
  if (lower.startsWith("lb")) return "lb";
  return null;
}

const FOOD_PROTEIN_RE = /\b(\d+(?:\.\d+)?)\s*(?:g\s*protein|protein|p)\b/gi;
const FOOD_CALORIES_RE = /\b(\d+(?:\.\d+)?)\s*(?:kcal|calories|cal)\b/gi;

function extractFoodMacros(text: string): {
  cleanedText: string;
  protein_grams?: number;
  calories?: number;
} {
  let protein_grams: number | undefined;
  let calories: number | undefined;

  const withoutProtein = text.replace(FOOD_PROTEIN_RE, (_match, value: string) => {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) {
      protein_grams = Math.round(parsed);
    }
    return " ";
  });

  const withoutCalories = withoutProtein.replace(FOOD_CALORIES_RE, (_match, value: string) => {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) {
      calories = Math.round(parsed);
    }
    return " ";
  });

  const cleanedText = withoutCalories.replace(/\s+/g, " ").trim();
  return {
    cleanedText,
    ...(protein_grams !== undefined ? { protein_grams } : {}),
    ...(calories !== undefined ? { calories } : {}),
  };
}

function parseFoodItems(
  text: string,
  allowAnyName = false,
): Array<{ name: string; quantity: number; unit?: string }> {
  const parts = text
    .split(/\s*(?:,|&|\band\b|\+)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) return [];

  const items: Array<{ name: string; quantity: number; unit?: string }> = [];
  for (const part of parts) {
    const match = part.match(FOOD_ITEM_RE);
    if (match) {
      const quantity = Number.parseFloat(match[1] ?? "");
      const unit = match[2]?.toLowerCase();
      const name = (match[3] ?? "").trim();
      if (Number.isFinite(quantity) && quantity > 0 && name) {
        items.push(unit ? { name, quantity, unit } : { name, quantity });
        continue;
      }
    }
    if (allowAnyName || FOOD_WORDS_RE.test(part) || parts.length > 1) {
      items.push({ name: part, quantity: 1 });
    }
  }

  return items;
}

export function parseSpotterText(rawText: string): ParseResult {
  const text = rawText.trim();

  if (/^start$/i.test(text)) {
    return {
      parsed: { kind: "start" },
      reply: `Welcome to Spotter! ${HELP_EXAMPLES}`,
    };
  }

  if (/^link$/i.test(text)) {
    return {
      parsed: { kind: "link" },
      reply: "Looking up your link code...",
    };
  }

  if (/^today$/i.test(text)) {
    return { parsed: { kind: "today" }, reply: "Checking today's log..." };
  }

  if (/^protein$/i.test(text)) {
    return { parsed: { kind: "protein" }, reply: "Checking today's protein..." };
  }

  const lastMatch = text.match(/^last\s+(.+)$/i);
  if (lastMatch && lastMatch[1]) {
    return {
      parsed: { kind: "last", exercise: lastMatch[1].trim() },
      reply: "Checking your last session...",
    };
  }

  if (/^week$/i.test(text)) {
    return { parsed: { kind: "week" }, reply: "Checking your last 7 days..." };
  }

  if (/^help$/i.test(text)) {
    return { parsed: { kind: "help" }, reply: HELP_TEXT };
  }

  const workoutMatch = text.match(WORKOUT_RE);
  if (workoutMatch) {
    const exercise = (workoutMatch[1] ?? "").trim();
    const sets = Number.parseInt(workoutMatch[2] ?? "", 10);
    const reps = Number.parseInt(workoutMatch[3] ?? "", 10);
    const weight = workoutMatch[4] ? Number.parseFloat(workoutMatch[4]) : null;
    const unit = normalizeUnit(workoutMatch[5]) ?? (weight !== null ? "kg" : null);

    if (sets > 0 && reps > 0 && !(weight === null && sets >= 20)) {
      const weightText = weight !== null ? ` @ ${weight}${unit ?? "kg"}` : "";
      return {
        parsed: { kind: "workout", exercise, sets, reps, weight, unit },
        reply: `Logged ${exercise}: ${sets}x${reps}${weightText}.`,
      };
    }
  }

  const singleWeightXReps = text.match(SINGLE_SET_WEIGHT_X_REPS_RE);
  if (singleWeightXReps) {
    const exercise = (singleWeightXReps[1] ?? "").trim();
    const weight = Number.parseFloat(singleWeightXReps[2] ?? "");
    const unit = normalizeUnit(singleWeightXReps[3]) ?? "kg";
    const reps = Number.parseInt(singleWeightXReps[4] ?? "", 10);
    if (reps > 0 && Number.isFinite(weight)) {
      return {
        parsed: { kind: "workout", exercise, sets: 1, reps, weight, unit },
        reply: `Logged ${exercise}: 1x${reps} @ ${weight}${unit}.`,
      };
    }
  }

  const singleReps = text.match(SINGLE_SET_REPS_RE);
  if (singleReps) {
    const exercise = (singleReps[1] ?? "").trim();
    const reps = Number.parseInt(singleReps[2] ?? "", 10);
    const weight = singleReps[3] ? Number.parseFloat(singleReps[3]) : null;
    const unit = normalizeUnit(singleReps[4]) ?? (weight !== null ? "kg" : null);
    if (reps > 0) {
      const weightText = weight !== null ? ` @ ${weight}${unit ?? "kg"}` : "";
      return {
        parsed: { kind: "workout", exercise, sets: 1, reps, weight, unit },
        reply: `Logged ${exercise}: 1x${reps}${weightText}.`,
      };
    }
  }

  const isQuestion =
    /\?$/.test(text.trim()) ||
    /^(how\s+much|how\s+many|what|when|why|can\s+i|should\s+i)\b/i.test(text.trim());
  const { cleanedText, protein_grams, calories } = extractFoodMacros(text);
  const hasExplicitMacros = protein_grams !== undefined || calories !== undefined;
  const hasFoodSignal =
    !isQuestion &&
    cleanedText.length > 0 &&
    (FOOD_WORDS_RE.test(cleanedText) || /^\d+\s+[a-zA-Z]/.test(cleanedText) || hasExplicitMacros);
  if (hasFoodSignal) {
    const items = parseFoodItems(cleanedText, hasExplicitMacros);
    if (items.length > 0) {
      const totals = items.reduce(
        (acc, item) => {
          const base = lookupFoodNutrition(item.name);
          acc.protein += Math.round(base.protein_grams * item.quantity);
          acc.calories += Math.round(base.calories * item.quantity);
          return acc;
        },
        { protein: 0, calories: 0 },
      );

      if (hasExplicitMacros) {
        const finalProtein = protein_grams ?? totals.protein;
        const finalCalories = calories ?? totals.calories;
        return {
          parsed: {
            kind: "food",
            items,
            protein_grams: finalProtein,
            calories: finalCalories,
          },
          reply: `Logged food: ${cleanedText} (${finalProtein}g protein, ${finalCalories} kcal).`,
        };
      }

      const summary = items
        .map((item) =>
          item.unit ? `${item.quantity}${item.unit} ${item.name}` : `${item.quantity} ${item.name}`,
        )
        .join(", ");
      const hint =
        totals.protein === 0 && totals.calories === 0
          ? " Add macros like 30p 400kcal next time."
          : "";
      return {
        parsed: { kind: "food", items },
        reply: `Logged food: ${summary} (${totals.protein}g protein, ${totals.calories} kcal).${hint}`,
      };
    }
  }

  return {
    parsed: { kind: "unknown" },
    reply: `Couldn't parse that. ${HELP_SHORT}`,
  };
}
