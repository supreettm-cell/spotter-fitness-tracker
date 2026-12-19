import { normalizeExerciseName } from "@/lib/exercises";
import {
  computeFoodTotals,
  estimateCaloriesFromProtein,
  MAX_FOOD_CALORIES,
  MAX_FOOD_PROTEIN,
} from "@/lib/nutrition";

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
  | { kind: "stop" }
  | { kind: "goal"; grams: number }
  | { kind: "get_goal" }
  | { kind: "steps"; steps: number }
  | { kind: "multi_workout"; workouts: Array<Extract<ParsedMessage, { kind: "workout" }>> }
  | { kind: "unknown" };

export interface ParseResult {
  parsed: ParsedMessage;
  reply: string;
}

export const HELP_TEXT =
  "Commands: TODAY (today's log), PROTEIN (vs your goal), LAST squat (last set), WEEK (7-day summary), LINK (app code). Or text: squat 3x8 50kg / 2 eggs 12p.";

export const HELP_SHORT =
  "Text sets (squat 3x8 50kg), food (2 eggs 12p), or TODAY, PROTEIN, LAST squat, WEEK, LINK, HELP.";

const HELP_EXAMPLES =
  'Try a workout like "squat 3x8 50kg" or food like "2 eggs and dal".';

const WORKOUT_RE =
  /^([a-zA-Z][a-zA-Z0-9\s-]{1,40}?)\s+(\d+)\s*[xX×*]\s*(\d+)(?:\s*(?:@|at)?\s*(?:(bodyweight|bw)|(-?\d+(?:\.\d+)?)\s*(kg|kgs|kilo|kilos|lb|lbs|pound|pounds)?))?$/i;

// "squat 50kg 3x8" and "lat pulldown 45 3x10" (a bare number is kg).
const WEIGHT_BEFORE_SETS_RE =
  /^([a-zA-Z][a-zA-Z0-9\s-]{1,40}?)\s+(\d+(?:\.\d+)?)\s*(kg|kgs|kilo|kilos|lb|lbs|pound|pounds)?\s+(\d+)\s*[xX×*]\s*(\d+)$/i;

// "3x10 lat pulldown 45" (a bare number is kg).
const SETS_FIRST_RE =
  /^(\d+)\s*[xX×*]\s*(\d+)\s+([a-zA-Z][a-zA-Z\s-]{1,40}?)(?:\s+(?:@|at)?\s*(?:(bodyweight|bw)|(\d+(?:\.\d+)?)\s*(kg|kgs|kilo|kilos|lb|lbs|pound|pounds)?))?$/i;

const SINGLE_SET_WEIGHT_X_REPS_RE =
  /^([a-zA-Z][a-zA-Z0-9\s-]{1,40}?)\s+(?:@|at)?\s*(\d+(?:\.\d+)?)\s*(kg|kgs|lb|lbs)?\s*[xX×]\s*(\d+)$/i;

const SINGLE_SET_REPS_RE =
  /^([a-zA-Z][a-zA-Z0-9\s-]{1,40}?)\s+(\d+)\s*reps?(?:\s*(?:@|at)?\s*(\d+(?:\.\d+)?)\s*(kg|kgs|lb|lbs)?)?$/i;

const FOOD_WORDS_RE =
  /\b(eggs?|dal|rice|chicken|paneer|tofu|oats|oatmeal|milk|yogurt|shake|banana|apple|bread|roti|chapati|fish|beef|pork|turkey|salad|soup|beans|lentils|whey|protein|cheese|nuts|almonds)\b/i;

const FOOD_ITEM_RE =
  /^(\d+(?:\.\d+)?)\s*(?:(g|kg|ml|l|oz|cup|cups|tbsp|tsp|scoop|scoops|bowl|bowls|plate|plates|glass|glasses|slice|slices|piece|pieces)\s+)?(.+)$/i;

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

const MASS_UNITS_RE = /^(?:g|kg|ml|l|oz)$/i;

/** "2 eggs", "dal" (no leading 1), "200g chicken breast", "1 scoop whey". */
export function formatFoodItem(item: { name: string; quantity: number; unit?: string }): string {
  if (item.unit) {
    return MASS_UNITS_RE.test(item.unit)
      ? `${item.quantity}${item.unit} ${item.name}`
      : `${item.quantity} ${item.unit} ${item.name}`;
  }
  return item.quantity === 1 ? item.name : `${item.quantity} ${item.name}`;
}

/** Drops words that are not part of the food name: had, ate, for lunch, maybe... */
export function stripFoodFiller(text: string): string {
  return text
    .replace(/\b(?:for|at|during|after|before)\s+(?:my\s+)?(?:lunch|dinner|breakfast|brunch|supper|snacks?)\b/gi, " ")
    .replace(/\b(?:i\s+)?(?:just\s+)?(?:had|ate|eaten|having|eating)\b/gi, " ")
    .replace(/\b(?:i|i'?ve|just|maybe|about|around|roughly|approx|today)\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/\s*,(?:\s*,)+/g, ",")
    .replace(/^[\s,]+|[\s,]+$/g, "")
    .replace(/\s+(?:with|and|of)$/i, "")
    .replace(/[\s,]+$/g, "")
    .trim();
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
  `^([a-zA-Z][a-zA-Z0-9\\s-]{1,40}?)\\s+(\\d+)\\s+sets?(?:\\s+of)?[,\\s]+(\\d+)(?:\\s+reps?)?(?:[,\\s]+(?:@|at|with)?\\s*(\\d+(?:\\.\\d+)?)\\s*${WEIGHT_UNIT_PAT}?)?$`,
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

  // Checked before LAST so "delete last" is never read as a LAST lookup.
  if (/^(?:delete|remove|undo)\s+(?:the\s+|my\s+)?last(?:\s+(?:one|set|entry|item|food|meal|log))?$/i.test(text)) {
    return { parsed: { kind: "undo" }, reply: "Undoing last item..." };
  }

  const deleteLastMatch = text.match(/^(?:delete|remove)\s+(?:the\s+|my\s+)?last\s+(.+)$/i);
  if (deleteLastMatch) {
    return {
      parsed: { kind: "delete_last", exercise: normalizeExerciseName(deleteLastMatch[1] ?? "") },
      reply: "Removing last set...",
    };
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

  if (/^(?:stop|stopall|unsubscribe|cancel|end|quit)$/i.test(text)) {
    return {
      parsed: { kind: "stop" },
      reply: "You're unsubscribed from Spotter. Text START to come back.",
    };
  }

  const goalMatch = text.match(/^(?:goal|set\s+(?:my\s+)?protein\s+goal(?:\s+to)?)\s+(\d+)\s*g?$/i);
  if (goalMatch) {
    const grams = Number.parseInt(goalMatch[1] ?? "", 10);
    if (grams > 0 && grams <= 500) {
      return {
        parsed: { kind: "goal", grams },
        reply: `Daily protein goal set to ${grams}g.`,
      };
    }
  }

  if (/^(?:what'?s\s+my\s+protein\s+goal|my\s+protein\s+goal)$/i.test(text)) {
    return { parsed: { kind: "get_goal" }, reply: "" };
  }

  if (/^(?:did\s+(?:legs|push|pull|chest|back|arms|shoulders)\s+today|(?:leg|push|pull|chest|back|arms|shoulders)\s+day\s+done)$/i.test(text)) {
    return {
      parsed: { kind: "unknown" },
      reply: "Nice! Text your sets like squat 3x8 60kg so I can track them.",
    };
  }

  const stepsMatch = text.match(/^(?:walked\s+)?(\d+)\s+steps?$/i);
  if (stepsMatch) {
    const steps = Number.parseInt(stepsMatch[1] ?? "", 10);
    if (steps > 0) {
      return {
        parsed: { kind: "steps", steps },
        reply: `Logged ${steps} steps.`,
      };
    }
  }

  if (/(?:,|\band\b)/i.test(text) && /\d+\s*[xX×*]\s*\d+/.test(text)) {
    const segments = text.split(/\s*(?:,|\band\b)\s*/i).map((s) => s.trim()).filter(Boolean);
    if (segments.length >= 2) {
      const subResults = segments.map((seg) => parseSpotterText(seg));
      if (subResults.every((r) => r.parsed.kind === "workout")) {
        const workouts = subResults.map(
          (r) => r.parsed as Extract<ParsedMessage, { kind: "workout" }>,
        );
        return {
          parsed: { kind: "multi_workout", workouts },
          reply: subResults.map((r) => r.reply).join(" "),
        };
      }
    }
  }

  const setsFirstMatch = text.match(SETS_FIRST_RE);
  if (setsFirstMatch) {
    const sets = Number.parseInt(setsFirstMatch[1] ?? "", 10);
    const reps = Number.parseInt(setsFirstMatch[2] ?? "", 10);
    const exercise = normalizeExerciseName(setsFirstMatch[3] ?? "");
    const isBw = Boolean(setsFirstMatch[4]);
    const weight = isBw ? 0 : setsFirstMatch[5] ? Number.parseFloat(setsFirstMatch[5]) : null;
    const unit = isBw ? "kg" : normalizeUnit(setsFirstMatch[6]) ?? (weight !== null ? "kg" : null);
    if (exercise) {
      if (!isWorkoutWithinLimits(sets, reps, weight, unit)) {
        return { parsed: { kind: "unknown" }, reply: SANITY_LIMIT_REPLY };
      }
      const weightText = isBw ? " @ BW" : weight !== null ? ` @ ${weight}${unit ?? "kg"}` : "";
      return {
        parsed: { kind: "workout", exercise, sets, reps, weight, unit },
        reply: `Logged ${exercise}: ${sets}x${reps}${weightText}.`,
      };
    }
  }

  const weightBeforeMatch = text.match(WEIGHT_BEFORE_SETS_RE);
  if (weightBeforeMatch) {
    const exercise = normalizeExerciseName(weightBeforeMatch[1] ?? "");
    const weight = Number.parseFloat(weightBeforeMatch[2] ?? "");
    const unit = normalizeUnit(weightBeforeMatch[3]) ?? "kg";
    const sets = Number.parseInt(weightBeforeMatch[4] ?? "", 10);
    const reps = Number.parseInt(weightBeforeMatch[5] ?? "", 10);
    if (!isWorkoutWithinLimits(sets, reps, weight, unit)) {
      return { parsed: { kind: "unknown" }, reply: SANITY_LIMIT_REPLY };
    }
    return {
      parsed: { kind: "workout", exercise, sets, reps, weight, unit },
      reply: `Logged ${exercise}: ${sets}x${reps} @ ${weight}${unit}.`,
    };
  }

  const workoutMatch = text.match(WORKOUT_RE);
  if (workoutMatch) {
    const exercise = normalizeExerciseName(workoutMatch[1] ?? "");
    const sets = Number.parseInt(workoutMatch[2] ?? "", 10);
    const reps = Number.parseInt(workoutMatch[3] ?? "", 10);
    const isBw = Boolean(workoutMatch[4]);
    const weight = isBw ? 0 : workoutMatch[5] ? Number.parseFloat(workoutMatch[5]) : null;
    const unit = isBw ? "kg" : normalizeUnit(workoutMatch[6]) ?? (weight !== null ? "kg" : null);

    if (sets >= 0 && reps >= 0 && !(weight === null && sets >= 20)) {
      if (!isWorkoutWithinLimits(sets, reps, weight, unit)) {
        return { parsed: { kind: "unknown" }, reply: SANITY_LIMIT_REPLY };
      }
      const weightText = isBw ? " @ BW" : weight !== null ? ` @ ${weight}${unit ?? "kg"}` : "";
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
  const macros = extractFoodMacros(text);
  const { protein_grams, calories } = macros;
  const cleanedText = stripFoodFiller(macros.cleanedText);
  const hasExplicitMacros = protein_grams !== undefined || calories !== undefined;
  const hasFoodSignal =
    !isQuestion &&
    cleanedText.length > 0 &&
    (FOOD_WORDS_RE.test(cleanedText) || /^\d+\s+[a-zA-Z]/.test(cleanedText) || hasExplicitMacros);
  if (/\b\d+\s*[x×]\s*\d+\b/i.test(text) && /\s+and\s+/i.test(text)) {
    const firstPart = text.split(/\s+and\s+/i)[0]?.trim();
    if (firstPart) {
      const workoutResult = parseSpotterText(firstPart);
      if (workoutResult.parsed.kind === "workout") {
        return workoutResult;
      }
    }
  }

  if (hasFoodSignal) {
    const items = parseFoodItems(cleanedText, hasExplicitMacros);
    if (items.length > 0) {
      const rawTotals = computeFoodTotals(items);
      const totals = { protein: rawTotals.protein_grams, calories: rawTotals.calories };

      if (totals.protein > MAX_FOOD_PROTEIN || totals.calories > MAX_FOOD_CALORIES) {
        return { parsed: { kind: "unknown" }, reply: "That looks off. Try like 2 eggs 12p." };
      }

      const summary = items.map(formatFoodItem).join(", ");

      if (hasExplicitMacros) {
        const finalProtein = protein_grams ?? totals.protein;
        // Only protein given and the food is not in the lookup: estimate the calories.
        const estimated = calories === undefined && totals.calories === 0 && finalProtein > 0;
        const finalCalories = estimated
          ? estimateCaloriesFromProtein(finalProtein)
          : (calories ?? totals.calories);
        return {
          parsed: {
            kind: "food",
            items,
            protein_grams: finalProtein,
            calories: finalCalories,
          },
          reply: `Logged food: ${summary} (${finalProtein}g protein, ${estimated ? "~" : ""}${finalCalories} kcal).`,
        };
      }

      if (totals.protein === 0 && totals.calories === 0 && !FOOD_WORDS_RE.test(cleanedText)) {
        return {
          parsed: { kind: "unknown" },
          reply: `Couldn't parse that. ${HELP_SHORT}`,
        };
      }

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
