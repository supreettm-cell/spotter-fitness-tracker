import { normalizeExerciseName } from "@/lib/exercises";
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
      weights?: number[];
    }
  | {
      kind: "cardio";
      activity: string;
      duration_sec?: number;
      distance_km?: number;
    }
  | {
      kind: "food";
      items: Array<{ name: string; quantity: number; unit?: string }>;
      protein_grams?: number | undefined;
      calories?: number | undefined;
    }
  | { kind: "plan"; goal: string }
  | { kind: "undo" }
  | { kind: "delete_last"; exercise: string }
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
  if (lower.startsWith("kg") || lower.startsWith("kilo")) return "kg";
  if (lower.startsWith("lb") || lower.startsWith("pound")) return "lb";
  return null;
}

const FOOD_PROTEIN_RE = /\b(\d+(?:\.\d+)?)\s*(?:(?:g|grams?)\s*protein|protein|p)\b/gi;
const FOOD_CALORIES_RE = /\b(\d+(?:\.\d+)?)\s*(?:kcal|calories|cal)\b/gi;

export function extractFoodMacros(text: string): {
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
  for (const rawPart of parts) {
    const part = rawPart.replace(/^(?:ate|had|eaten)\s+/i, "").trim();
    if (!part) continue;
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

const WEIGHT_UNIT_PAT = "(kg|kgs|kilo|kilos|lb|lbs|pound|pounds)";
const NATURAL_WORKOUT_SETS_EX_REPS_RE = new RegExp(
  `^(?:did\\s+)?(\\d+)\\s+sets?\\s+(?:of\\s+)?([a-zA-Z][a-zA-Z0-9\\s-]{1,40}?)[,\\s]+(\\d+)\\s+reps?(?:[,\\s]+(?:@|at)?\\s*(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT_PAT}?)?$`,
  "i",
);
const NATURAL_WORKOUT_EX_SETS_REPS_RE = new RegExp(
  `^([a-zA-Z][a-zA-Z0-9\\s-]{1,40}?)\\s+(\\d+)\\s+sets?[,\\s]+(\\d+)\\s+reps?(?:[,\\s]+(?:@|at)?\\s*(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT_PAT}?)?$`,
  "i",
);
const NATURAL_WORKOUT_SETS_REPS_EX_RE = new RegExp(
  `^(?:did\\s+)?(\\d+)\\s+sets?\\s+(?:of\\s+)?(\\d+)\\s+(?:reps?\\s+(?:of\\s+)?)?([a-zA-Z][a-zA-Z0-9\\s-]{1,40}?)(?:\\s+(?:@|at)\\s*(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT_PAT}?)?$`,
  "i",
);
const NATURAL_WORKOUT_EX_WEIGHT_FOR_REPS_RE = new RegExp(
  `^([a-zA-Z][a-zA-Z0-9\\s-]{1,40}?)\\s+(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT_PAT}\\s+for\\s+(\\d+)(?:\\s+reps?)?$`,
  "i",
);

function parseNaturalWorkout(text: string): ParseResult | null {
  const m1 = text.match(NATURAL_WORKOUT_SETS_EX_REPS_RE);
  if (m1) {
    const sets = Number.parseInt(m1[1] ?? "", 10);
    const exercise = normalizeExerciseName(m1[2] ?? "");
    const reps = Number.parseInt(m1[3] ?? "", 10);
    const weight = m1[4] ? Number.parseFloat(m1[4]) : null;
    const unit = normalizeUnit(m1[5]) ?? (weight !== null ? "kg" : null);
    if (sets > 0 && reps > 0 && exercise) {
      const weightText = weight !== null ? ` @ ${weight}${unit ?? "kg"}` : "";
      return {
        parsed: { kind: "workout", exercise, sets, reps, weight, unit },
        reply: `Logged ${exercise}: ${sets}x${reps}${weightText}.`,
      };
    }
  }

  const m2 = text.match(NATURAL_WORKOUT_EX_SETS_REPS_RE);
  if (m2) {
    const exercise = normalizeExerciseName(m2[1] ?? "");
    const sets = Number.parseInt(m2[2] ?? "", 10);
    const reps = Number.parseInt(m2[3] ?? "", 10);
    const weight = m2[4] ? Number.parseFloat(m2[4]) : null;
    const unit = normalizeUnit(m2[5]) ?? (weight !== null ? "kg" : null);
    if (sets > 0 && reps > 0 && exercise) {
      const weightText = weight !== null ? ` @ ${weight}${unit ?? "kg"}` : "";
      return {
        parsed: { kind: "workout", exercise, sets, reps, weight, unit },
        reply: `Logged ${exercise}: ${sets}x${reps}${weightText}.`,
      };
    }
  }

  const m3 = text.match(NATURAL_WORKOUT_SETS_REPS_EX_RE);
  if (m3) {
    const sets = Number.parseInt(m3[1] ?? "", 10);
    const reps = Number.parseInt(m3[2] ?? "", 10);
    const exercise = normalizeExerciseName(m3[3] ?? "");
    const weight = m3[4] ? Number.parseFloat(m3[4]) : null;
    const unit = normalizeUnit(m3[5]) ?? (weight !== null ? "kg" : null);
    if (sets > 0 && reps > 0 && exercise) {
      const weightText = weight !== null ? ` @ ${weight}${unit ?? "kg"}` : "";
      return {
        parsed: { kind: "workout", exercise, sets, reps, weight, unit },
        reply: `Logged ${exercise}: ${sets}x${reps}${weightText}.`,
      };
    }
  }

  const m4 = text.match(NATURAL_WORKOUT_EX_WEIGHT_FOR_REPS_RE);
  if (m4) {
    const exercise = normalizeExerciseName(m4[1] ?? "");
    const weight = Number.parseFloat(m4[2] ?? "");
    const unit = normalizeUnit(m4[3]) ?? "kg";
    const reps = Number.parseInt(m4[4] ?? "", 10);
    if (reps > 0 && Number.isFinite(weight) && exercise) {
      return {
        parsed: { kind: "workout", exercise, sets: 1, reps, weight, unit },
        reply: `Logged ${exercise}: 1x${reps} @ ${weight}${unit}.`,
      };
    }
  }

  return null;
}

export const SANITY_LIMIT_REPLY = "That looks off. Try like squat 3x8 50kg.";

export function isWorkoutWithinLimits(
  sets: number,
  reps: number,
  weight: number | null,
  unit: "kg" | "lb" | null,
): boolean {
  if (!Number.isFinite(sets) || sets < 1 || sets > 20) return false;
  if (!Number.isFinite(reps) || reps < 1 || reps > 100) return false;
  if (weight !== null) {
    const maxWeight = unit === "lb" ? 1100 : 500;
    if (!Number.isFinite(weight) || weight < 0 || weight > maxWeight) return false;
  }
  return true;
}

function parseCardioOrHold(text: string): ParseResult | null {
  const secMatch = text.match(/^([a-zA-Z][a-zA-Z\s-]{1,30}?)\s+(\d+(?:\.\d+)?)\s*(?:sec|secs|s|min|mins|m)$/i);
  if (secMatch) {
    const activity = (secMatch[1] ?? "").trim().toLowerCase();
    const rawVal = Number.parseFloat(secMatch[2] ?? "");
    const isMin = /\b(?:min|mins|m)$/i.test(text);
    const duration_sec = Math.round(isMin ? rawVal * 60 : rawVal);
    if (Number.isFinite(duration_sec) && duration_sec > 0) {
      return {
        parsed: { kind: "cardio", activity, duration_sec },
        reply: `Logged ${activity}: ${duration_sec} s.`,
      };
    }
  }

  const distMatch = text.match(/^(?:ran|run|jog|jogged|walk|walked|cycle|cycled|swim|swam)\s+(\d+(?:\.\d+)?)\s*km$/i);
  if (distMatch) {
    const distance_km = Number.parseFloat(distMatch[1] ?? "");
    if (Number.isFinite(distance_km) && distance_km > 0) {
      return {
        parsed: { kind: "cardio", activity: "run", distance_km },
        reply: `Logged run: ${distance_km} km.`,
      };
    }
  }
  return null;
}

function parseMultiWeightWorkout(text: string): ParseResult | null {
  const m = text.match(
    /^([a-zA-Z][a-zA-Z0-9\s-]{1,40}?)\s+(\d+)\s*[xX×]\s*(\d+)\s+((?:\d+(?:\.\d+)?\s*(?:kg|kgs|kilo|kilos|lb|lbs|pound|pounds)\s*){2,})$/i,
  );
  if (!m) return null;
  const exercise = normalizeExerciseName(m[1] ?? "");
  const sets = Number.parseInt(m[2] ?? "", 10);
  const reps = Number.parseInt(m[3] ?? "", 10);
  const weightMatches = [...(m[4] ?? "").matchAll(/(\d+(?:\.\d+)?)\s*(kg|kgs|kilo|kilos|lb|lbs|pound|pounds)/gi)];
  const weights = weightMatches.map((wm) => Number.parseFloat(wm[1] ?? "0"));
  const unit = normalizeUnit(weightMatches[0]?.[2]) ?? "kg";
  if (weights.length < 2) return null;
  for (const w of weights) {
    if (!isWorkoutWithinLimits(sets, reps, w, unit)) {
      return { parsed: { kind: "unknown" }, reply: SANITY_LIMIT_REPLY };
    }
  }
  return {
    parsed: { kind: "workout", exercise, sets, reps, weight: weights[0] ?? 0, unit, weights },
    reply: `Logged ${exercise}: ${sets}x${reps} @ ${weights.join("/")}${unit}.`,
  };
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
      parsed: { kind: "last", exercise: normalizeExerciseName(lastMatch[1] ?? "") },
      reply: "Checking your last session...",
    };
  }

  if (/^week$/i.test(text)) {
    return { parsed: { kind: "week" }, reply: "Checking your last 7 days..." };
  }

  if (/^help$/i.test(text)) {
    return { parsed: { kind: "help" }, reply: HELP_TEXT };
  }

  if (/^undo$/i.test(text)) {
    return { parsed: { kind: "undo" }, reply: "Undoing last item..." };
  }

  const deleteLastMatch = text.match(/^delete\s+last\s+(.+)$/i);
  if (deleteLastMatch) {
    return {
      parsed: { kind: "delete_last", exercise: normalizeExerciseName(deleteLastMatch[1] ?? "") },
      reply: "Removing last set...",
    };
  }

  const cardio = parseCardioOrHold(text);
  if (cardio) {
    return cardio;
  }

  const multiWeight = parseMultiWeightWorkout(text);
  if (multiWeight) {
    return multiWeight;
  }

  const naturalWorkout = parseNaturalWorkout(text);
  if (naturalWorkout) {
    return naturalWorkout;
  }

  const workoutMatch = text.match(WORKOUT_RE);
  if (workoutMatch) {
    const exercise = normalizeExerciseName(workoutMatch[1] ?? "");
    const sets = Number.parseInt(workoutMatch[2] ?? "", 10);
    const reps = Number.parseInt(workoutMatch[3] ?? "", 10);
    const weight = workoutMatch[4] ? Number.parseFloat(workoutMatch[4]) : null;
    const unit = normalizeUnit(workoutMatch[5]) ?? (weight !== null ? "kg" : null);

    if (sets >= 0 && reps >= 0 && !(weight === null && sets >= 20)) {
      if (!isWorkoutWithinLimits(sets, reps, weight, unit)) {
        return { parsed: { kind: "unknown" }, reply: SANITY_LIMIT_REPLY };
      }
      const weightText = weight !== null ? ` @ ${weight}${unit ?? "kg"}` : "";
      return {
        parsed: { kind: "workout", exercise, sets, reps, weight, unit },
        reply: `Logged ${exercise}: ${sets}x${reps}${weightText}.`,
      };
    }
  }

  const singleWeightXReps = text.match(SINGLE_SET_WEIGHT_X_REPS_RE);
  if (singleWeightXReps) {
    const exercise = normalizeExerciseName(singleWeightXReps[1] ?? "");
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
    const exercise = normalizeExerciseName(singleReps[1] ?? "");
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
          const scale = item.unit === "g" ? item.quantity / 100 : item.quantity;
          acc.protein += Math.round(base.protein_grams * scale);
          acc.calories += Math.round(base.calories * scale);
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
