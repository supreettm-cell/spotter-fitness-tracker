import type { SupabaseClient } from "@supabase/supabase-js";
import type { ParsedMessage } from "./text-parser";
import { lookupFoodNutrition } from "./text-sync";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const PROTEIN_GOAL = 120;

export interface ChatTurnRow {
  created_at: string;
  parsed: ParsedMessage | null;
}

/** Returns YYYY-MM-DD in IST (Asia/Kolkata) for a given Date or ISO string. */
export function istDayKey(input: Date | string): string {
  const ms = typeof input === "string" ? Date.parse(input) : input.getTime();
  const ist = new Date(ms + IST_OFFSET_MS);
  return ist.toISOString().slice(0, 10);
}

/** Returns ISO timestamp for start of today in IST. */
export function startOfTodayIstIso(now: Date = new Date()): string {
  const day = istDayKey(now);
  const utcMs = Date.parse(`${day}T00:00:00.000Z`) - IST_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

/** Returns ISO timestamp for 7 days ago (start of day) in IST. */
export function sevenDaysAgoIstIso(now: Date = new Date()): string {
  const startTodayMs = Date.parse(startOfTodayIstIso(now));
  return new Date(startTodayMs - 6 * 24 * 60 * 60 * 1000).toISOString();
}

function clampReply(text: string): string {
  if (text.length <= 320) return text;
  return `${text.slice(0, 317)}...`;
}

function formatIstShortDate(iso: string): string {
  const ms = Date.parse(iso) + IST_OFFSET_MS;
  const d = new Date(ms);
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${weekdays[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
}

function foodTotals(parsed: Extract<ParsedMessage, { kind: "food" }>): { protein: number; calories: number } {
  if (parsed.protein_grams !== undefined || parsed.calories !== undefined) {
    return {
      protein: parsed.protein_grams ?? 0,
      calories: parsed.calories ?? 0,
    };
  }
  return parsed.items.reduce(
    (acc, item) => {
      const base = lookupFoodNutrition(item.name);
      acc.protein += Math.round(base.protein_grams * item.quantity);
      acc.calories += Math.round(base.calories * item.quantity);
      return acc;
    },
    { protein: 0, calories: 0 },
  );
}

export function buildTodayReply(turns: ChatTurnRow[], now: Date = new Date()): string {
  const todayKey = istDayKey(now);
  const grouped = new Map<string, string[]>();
  let protein = 0;
  let calories = 0;

  const chronological = [...turns].reverse();
  for (const turn of chronological) {
    if (!turn.parsed || istDayKey(turn.created_at) !== todayKey) continue;
    if (turn.parsed.kind === "workout") {
      const w = turn.parsed.weight !== null ? ` @ ${turn.parsed.weight}${turn.parsed.unit ?? "kg"}` : "";
      const entry = `${turn.parsed.sets}x${turn.parsed.reps}${w}`;
      const existing = grouped.get(turn.parsed.exercise);
      if (existing) {
        existing.push(entry);
      } else {
        grouped.set(turn.parsed.exercise, [entry]);
      }
    } else if (turn.parsed.kind === "food") {
      const totals = foodTotals(turn.parsed);
      protein += totals.protein;
      calories += totals.calories;
    }
  }

  if (grouped.size === 0 && protein === 0 && calories === 0) {
    return "No workouts or meals logged today yet. Text a set or meal to start!";
  }

  const foodPart = `Food: ${protein}g protein, ${calories} kcal.`;
  if (grouped.size === 0) {
    return clampReply(`Today: no sets yet. ${foodPart}`);
  }

  const exerciseParts = Array.from(grouped.entries()).map(
    ([exercise, sets]) => `${exercise} ${sets.join(", ")}.`,
  );

  const maxLen = 320;
  let shown: string[] = [];
  for (let i = 0; i < exerciseParts.length; i++) {
    const candidate = `Today: ${[...shown, exerciseParts[i]].join(" ")} ${foodPart}`;
    const remaining = exerciseParts.length - (i + 1);
    const suffix = remaining > 0 ? ` +${remaining} more` : "";
    if (candidate.length + suffix.length <= maxLen || shown.length === 0) {
      shown.push(exerciseParts[i]!);
    } else {
      return `Today: ${shown.join(" ")} +${exerciseParts.length - shown.length} more ${foodPart}`.slice(
        0,
        maxLen,
      );
    }
  }

  return `Today: ${shown.join(" ")} ${foodPart}`.slice(0, maxLen);
}

export function buildProteinReply(turns: ChatTurnRow[], now: Date = new Date()): string {
  const todayKey = istDayKey(now);
  let protein = 0;
  let calories = 0;

  for (const turn of turns) {
    if (!turn.parsed || istDayKey(turn.created_at) !== todayKey) continue;
    if (turn.parsed.kind === "food") {
      const totals = foodTotals(turn.parsed);
      protein += totals.protein;
      calories += totals.calories;
    }
  }

  const remaining = Math.max(0, PROTEIN_GOAL - protein);
  const status = remaining > 0 ? `${remaining}g to go.` : "Goal hit!";
  return clampReply(`${protein}g of ${PROTEIN_GOAL}g protein today (${calories} kcal). ${status}`);
}

export function buildLastReply(turns: ChatTurnRow[], exerciseQuery: string): string {
  const needle = exerciseQuery.trim().toLowerCase();
  const sorted = [...turns].sort((a, b) => b.created_at.localeCompare(a.created_at));

  for (const turn of sorted) {
    if (!turn.parsed || turn.parsed.kind !== "workout") continue;
    const ex = turn.parsed.exercise;
    if (!ex.toLowerCase().includes(needle)) continue;

    const unit = turn.parsed.unit ?? "kg";
    const weightPart = turn.parsed.weight !== null ? ` @ ${turn.parsed.weight}${unit}` : "";
    const dateStr = formatIstShortDate(turn.created_at);
    const suggestion =
      turn.parsed.weight !== null && turn.parsed.reps > 0
        ? ` Try ${turn.parsed.weight + 2.5}${unit} today.`
        : "";
    return clampReply(
      `Last ${ex}: ${turn.parsed.sets}x${turn.parsed.reps}${weightPart} on ${dateStr}.${suggestion}`,
    );
  }

  return clampReply(`No history for ${exerciseQuery} yet. Text "${exerciseQuery} 3x8 50kg" to log it.`);
}

export function buildWeekReply(turns: ChatTurnRow[], now: Date = new Date()): string {
  const cutoff = sevenDaysAgoIstIso(now);
  const workoutDays = new Set<string>();
  let totalSets = 0;

  for (const turn of turns) {
    if (!turn.parsed || turn.parsed.kind !== "workout") continue;
    if (turn.created_at < cutoff) continue;
    workoutDays.add(istDayKey(turn.created_at));
    totalSets += turn.parsed.sets;
  }

  if (totalSets === 0) {
    return "No workouts logged in the last 7 days yet.";
  }

  const dayWord = workoutDays.size === 1 ? "workout" : "workouts";
  const setWord = totalSets === 1 ? "set" : "sets";
  return clampReply(`Last 7 days: ${workoutDays.size} ${dayWord}, ${totalSets} total ${setWord}.`);
}

export async function fetchSenderTurns(
  db: SupabaseClient,
  senderHash: string,
  sinceIso?: string,
): Promise<ChatTurnRow[]> {
  let query = db
    .from("chat_turns")
    .select("created_at, parsed")
    .eq("sender_hash", senderHash)
    .eq("direction", "in")
    .order("created_at", { ascending: false })
    .limit(200);

  if (sinceIso) {
    query = query.gte("created_at", sinceIso);
  }

  const { data, error } = await query;
  if (error || !Array.isArray(data)) return [];
  return (data as ChatTurnRow[]).filter(
    (row) => (row.parsed as { voided?: boolean } | null)?.voided !== true,
  );
}
