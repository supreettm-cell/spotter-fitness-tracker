export type ParsedMessage =
  | { kind: "start" }
  | { kind: "link" }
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
    }
  | { kind: "unknown" };

export interface ParseResult {
  parsed: ParsedMessage;
  reply: string;
}

const HELP_EXAMPLES =
  'Try a workout like "squat 3x8 50kg" or food like "2 eggs and dal".';

const WORKOUT_RE =
  /^([a-zA-Z][a-zA-Z0-9\s-]{1,40}?)\s+(\d+)\s*[xX×]\s*(\d+)(?:\s*(?:@|at)?\s*(\d+(?:\.\d+)?)\s*(kg|kgs|lb|lbs)?)?$/i;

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

function parseFoodItems(text: string): Array<{ name: string; quantity: number; unit?: string }> {
  const parts = text
    .split(/\s*(?:,|&|\band\b|\+)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) return [];

  const items: Array<{ name: string; quantity: number; unit?: string }> = [];
  for (const part of parts) {
    const match = part.match(FOOD_ITEM_RE);
    if (match) {
      const quantity = Number.parseFloat(match[1]);
      const unit = match[2]?.toLowerCase();
      const name = match[3].trim();
      if (Number.isFinite(quantity) && quantity > 0 && name) {
        items.push(unit ? { name, quantity, unit } : { name, quantity });
        continue;
      }
    }
    if (FOOD_WORDS_RE.test(part) || parts.length > 1) {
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

  const workoutMatch = text.match(WORKOUT_RE);
  if (workoutMatch) {
    const exercise = workoutMatch[1].trim();
    const sets = Number.parseInt(workoutMatch[2], 10);
    const reps = Number.parseInt(workoutMatch[3], 10);
    const weight = workoutMatch[4] ? Number.parseFloat(workoutMatch[4]) : null;
    const unit = normalizeUnit(workoutMatch[5]) ?? (weight !== null ? "kg" : null);

    if (sets > 0 && reps > 0) {
      const weightText = weight !== null ? ` @ ${weight}${unit ?? "kg"}` : "";
      return {
        parsed: { kind: "workout", exercise, sets, reps, weight, unit },
        reply: `Logged ${exercise}: ${sets}x${reps}${weightText}.`,
      };
    }
  }

  const hasFoodSignal = FOOD_WORDS_RE.test(text) || /^\d+\s+[a-zA-Z]/.test(text);
  if (hasFoodSignal) {
    const items = parseFoodItems(text);
    if (items.length > 0) {
      const summary = items
        .map((item) =>
          item.unit ? `${item.quantity}${item.unit} ${item.name}` : `${item.quantity} ${item.name}`,
        )
        .join(", ");
      return {
        parsed: { kind: "food", items },
        reply: `Logged food: ${summary}.`,
      };
    }
  }

  return {
    parsed: { kind: "unknown" },
    reply: `Couldn't parse that. ${HELP_EXAMPLES}`,
  };
}
