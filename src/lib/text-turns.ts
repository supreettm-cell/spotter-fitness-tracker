import { createHmac, randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyIntentWithGemini } from "./ai-intent";
import { normalizeExerciseName } from "./exercises";
import { STARTER_PLANS } from "./plans";
import {
  extractFoodMacros,
  HELP_SHORT,
  isWorkoutWithinLimits,
  parseSpotterText,
  SANITY_LIMIT_REPLY,
  type ParsedMessage,
} from "./text-parser";
import {
  buildLastReply,
  buildProteinReply,
  buildTodayReply,
  buildWeekReply,
  fetchSenderGoal,
  fetchSenderTurns,
  sevenDaysAgoIstIso,
  startOfTodayIstIso,
} from "./text-readback";
import { sendTelemetry } from "./text-telemetry";
import { estimateCaloriesFromProtein, lookupFoodNutrition } from "./nutrition";

export const DEMO_SENDER_HASH = "u_demo00000000000000000000";

const LINK_CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ23456789";

export function generateLinkCode(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += LINK_CODE_ALPHABET[randomInt(LINK_CODE_ALPHABET.length)];
  }
  return code;
}

export async function ensureLinkCode(
  db: SupabaseClient,
  senderHash: string,
): Promise<{ code: string | null; error: { code?: string; message?: string; hint?: string } | null }> {
  const { data: existing, error: selectErr } = await db
    .from("text_users")
    .select("link_code")
    .eq("phone_hash", senderHash)
    .maybeSingle();

  if (selectErr) {
    return { code: null, error: selectErr };
  }

  const existingCode = (existing as { link_code?: string | null } | null)?.link_code;
  if (existingCode) {
    return { code: existingCode, error: null };
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateLinkCode();
    const { error: upsertErr } = await db
      .from("text_users")
      .upsert({ phone_hash: senderHash, link_code: candidate }, { onConflict: "phone_hash" });

    if (!upsertErr) {
      return { code: candidate, error: null };
    }
    if ((upsertErr as { code?: string }).code === "23505") {
      continue;
    }
    return { code: null, error: upsertErr };
  }

  return { code: null, error: { message: "Failed to generate unique link code" } };
}

export function hashSender(phone: string, secret?: string): string {
  const hmacSecret = (secret ?? process.env["SENDER_HASH_SECRET"] ?? "").trim();
  const digest = createHmac("sha256", hmacSecret).update(phone.trim(), "utf8").digest("hex");
  return `u_${digest.slice(0, 24)}`;
}

export interface ProcessTurnInput {
  senderHash: string;
  text: string;
  webhookId?: string;
  db: SupabaseClient;
  deferOutInsert?: boolean;
}

export interface ProcessTurnResult {
  reply: string;
  parsed: ParsedMessage;
  saved: boolean;
  duplicate?: boolean;
  timings?: { parseMs: number; dbMs: number; aiMs: number };
}

function clampBody(text: string): string {
  return text.slice(0, 500);
}

export function logTextDbError(
  context: string,
  error: { code?: string; message?: string; hint?: string } | null | undefined,
): void {
  if (!error) return;
  console.error("[text-db]", {
    context,
    code: error.code ?? null,
  });
}

function formatStarterPlanReply(goal?: "full body" | "upper lower" | "push pull legs"): string {
  const targetName =
    goal === "upper lower"
      ? "Upper/Lower"
      : goal === "push pull legs"
        ? "Push Pull Legs"
        : "Full Body";
  const plan = STARTER_PLANS.find((p) => p.name === targetName) ?? STARTER_PLANS[0];
  const day = plan?.days[0];
  if (!day) {
    return "Full Body A: Squat 3x8, Bench press 3x8, Barbell row 3x8, Overhead press 3x10, Bicep curl 2x12. Text your sets as you go.";
  }
  const exercises = day.exercises.map((e) => `${e.name} ${e.sets}x${e.reps}`).join(", ");
  return `${day.name}: ${exercises}. Text your sets as you go.`;
}

function mapAiIntentToTurn(
  aiIntent: Awaited<ReturnType<typeof classifyIntentWithGemini>>,
): { parsed: ParsedMessage; reply: string } | null {
  if (aiIntent.intent === "workout") {
    const unit = aiIntent.unit ?? null;
    const weight = aiIntent.weight ?? null;
    if (!isWorkoutWithinLimits(aiIntent.sets, aiIntent.reps, weight, unit)) {
      return {
        parsed: { kind: "unknown" },
        reply: SANITY_LIMIT_REPLY,
      };
    }
    const parsed: ParsedMessage = {
      kind: "workout",
      exercise: normalizeExerciseName(aiIntent.exercise),
      sets: aiIntent.sets,
      reps: aiIntent.reps,
      weight,
      unit,
    };
    const weightPart =
      parsed.weight !== null ? ` ${parsed.weight}${parsed.unit ?? "kg"}` : "";
    return {
      parsed,
      reply: `Logged ${parsed.exercise} ${parsed.sets}x${parsed.reps}${weightPart}.`,
    };
  }
  if (aiIntent.intent === "food") {
    const qty = aiIntent.quantity ?? 1;
    const base = lookupFoodNutrition(aiIntent.name);
    const protein_grams = aiIntent.protein_grams ?? Math.round(base.protein_grams * qty);
    const lookedUp = aiIntent.calories ?? Math.round(base.calories * qty);
    const estimated = aiIntent.calories === undefined && lookedUp === 0 && protein_grams > 0;
    const calories = estimated ? estimateCaloriesFromProtein(protein_grams) : lookedUp;
    const parsed: ParsedMessage = {
      kind: "food",
      items: [{ name: aiIntent.name, quantity: qty }],
      protein_grams,
      calories,
    };
    return {
      parsed,
      reply: `Logged food: ${aiIntent.name} (${protein_grams}g protein, ${estimated ? "~" : ""}${calories} kcal).`,
    };
  }
  if (aiIntent.intent === "query") {
    const parsed: ParsedMessage =
      aiIntent.query === "last"
        ? { kind: "last", exercise: normalizeExerciseName(aiIntent.exercise ?? "") }
        : { kind: aiIntent.query };
    return { parsed, reply: "" };
  }
  if (aiIntent.intent === "plan") {
    return {
      parsed: { kind: "plan", goal: aiIntent.goal ?? "" },
      reply: formatStarterPlanReply(aiIntent.goal),
    };
  }
  if (aiIntent.intent === "chat") {
    return {
      parsed: { kind: "unknown" },
      reply: aiIntent.reply.slice(0, 300),
    };
  }
  return null;
}

const QUESTION_WORDS_RE =
  /\b(how|hw|what|wht|wat|whats|why|should|shud|can|is|does|which|suggest|tell me|give me|diet|plan|eat)\b/i;

function shouldPreferAiFirst(text: string): boolean {
  const trimmed = text.trim();
  const words = trimmed.split(/\s+/).filter(Boolean);
  const hasNumberUnit = /\b\d+(?:\.\d+)?\s*(?:x\d+|kg|lbs?|g|p|k?cal)\b/i.test(trimmed);
  if (hasNumberUnit && !trimmed.endsWith("?") && !QUESTION_WORDS_RE.test(trimmed)) {
    return false;
  }
  return (
    trimmed.endsWith("?") ||
    (words.length > 6 && !hasNumberUnit) ||
    QUESTION_WORDS_RE.test(trimmed)
  );
}

function isQuestionText(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed.endsWith("?") ||
    QUESTION_WORDS_RE.test(trimmed) ||
    /\b(what's next|whats next|next workout)\b/i.test(trimmed) ||
    /^(?:i'm|im|give me|tell me|can you|set)\b/i.test(trimmed)
  );
}

function builtInQuestionTip(text: string): string | null {
  const lower = text.toLowerCase();
  if (/\b(what should i train|workout today|what's next|whats next|next workout)\b/.test(lower)) {
    return formatStarterPlanReply();
  }
  if (
    /\b(wht|what|wat)\s+(should|shud)\s+(?:i\s+)?eat\b/.test(lower) ||
    /\b(high protein|hostel diet)\b/.test(lower) ||
    (/\bprotein\b/.test(lower) && /\b(hostel|mess|hit|cheap|get|eat)\b/.test(lower))
  ) {
    return "Hostel protein: eggs (6g each), dal (9g a bowl), paneer (18g per 100g), milk (8g a glass), soya chunks (26g per 50g), curd, chana, whey if you can. Aim for 1.6g per kg of bodyweight.";
  }
  if (/\b(sets?|reps?)\b/.test(lower)) {
    return "For muscle & strength: 3-4 sets of 6-12 reps per exercise, 2-3 hard exercises per muscle, 90s-2m rest.";
  }
  if (/\brest\s+days?\b|\brecovery\b/.test(lower)) {
    return "Take 1-2 rest days a week. Sleep 7-8h, hit your protein, and keep steps light on off days.";
  }
  if (/\bcreatine\b/.test(lower)) {
    return "Creatine monohydrate: 3-5g daily, any time, with water. No loading phase needed.";
  }
  if (/\b(bulk|bulking|cut|cutting)\b/.test(lower)) {
    return "Bulking: +250-300 kcal surplus with 1.6g/kg protein. Cutting: -300-500 kcal deficit, keep protein high and lift heavy.";
  }
  return null;
}

export function hashDemoSender(demoId?: string): string {
  const trimmed = (demoId ?? "").trim();
  if (!trimmed) return DEMO_SENDER_HASH;
  const secret = process.env["TEXT_HASH_SECRET"] ?? "spotter-dev-secret";
  const digest = createHmac("sha256", secret).update(trimmed).digest("hex").slice(0, 16);
  return `u_demo_${digest}`;
}

export async function withTurnDeadline<T>(
  work: Promise<T>,
  fallback: () => T,
  ms = 12_000,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback()), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function processSpotterTurn(input: ProcessTurnInput): Promise<ProcessTurnResult> {
  let parsed: ParsedMessage;
  let finalReply: string;
  let saved = true;
  let aiMs = 0;
  let fromAi = false;

  const parseStart = Date.now();
  const ruleResult = parseSpotterText(input.text);
  parsed = ruleResult.parsed;
  finalReply = ruleResult.reply;
  const parseMs = Date.now() - parseStart;

  if ((parsed.kind === "food" || parsed.kind === "workout") && shouldPreferAiFirst(input.text)) {
    parsed = { kind: "unknown" };
  }

  if (parsed.kind === "unknown") {
    const aiStart = Date.now();
    const aiIntent = await classifyIntentWithGemini(input.text);
    aiMs = Date.now() - aiStart;
    const mapped = mapAiIntentToTurn(aiIntent);
    if (mapped) {
      fromAi = true;
      parsed = mapped.parsed;
      finalReply = mapped.reply;
    } else if (isQuestionText(input.text)) {
      if (/\b(diet|eat)\b.*\btoday\b|\btoday\b.*\b(diet|eat)\b/i.test(input.text)) {
        parsed = { kind: "today" };
      } else {
        parsed = { kind: "unknown" };
        finalReply = builtInQuestionTip(input.text) ?? HELP_SHORT;
      }
    } else if (ruleResult.parsed.kind === "workout" || ruleResult.parsed.kind === "food") {
      parsed = ruleResult.parsed;
      finalReply = ruleResult.reply;
    }
  }

  const dbStart = Date.now();

  // Macros typed in the text win over what the AI guessed; the rule parser already applied them.
  if (parsed.kind === "food" && fromAi) {
    const macros = extractFoodMacros(input.text);
    if (macros.protein_grams !== undefined || macros.calories !== undefined) {
      const protein_grams = macros.protein_grams ?? parsed.protein_grams ?? 0;
      const known = macros.calories ?? parsed.calories ?? 0;
      const estimated = macros.calories === undefined && known === 0 && protein_grams > 0;
      const calories = estimated ? estimateCaloriesFromProtein(protein_grams) : known;
      parsed = {
        ...parsed,
        protein_grams,
        calories,
      };
      const foodLabel = parsed.items.map((item) => item.name).join(", ") || "food";
      finalReply = `Logged food: ${foodLabel} (${protein_grams}g protein, ${estimated ? "~" : ""}${calories} kcal).`;
    }
  }

  if (parsed.kind === "undo" || parsed.kind === "delete_last") {
    const { data: recentRows, error: fetchErr } = await input.db
      .from("chat_turns")
      .select("id, parsed")
      .eq("sender_hash", input.senderHash)
      .eq("direction", "in")
      .gte("created_at", startOfTodayIstIso())
      .order("created_at", { ascending: false })
      .limit(50);

    if (fetchErr || !Array.isArray(recentRows)) {
      finalReply = "Nothing to undo right now.";
    } else {
      const targetExercise =
        parsed.kind === "delete_last" ? normalizeExerciseName(parsed.exercise).toLowerCase() : null;
      const match = (recentRows as Array<{ id: string; parsed: Record<string, unknown> | null }>).find(
        (row) => {
          const p = row.parsed;
          if (!p || p["voided"] === true) return false;
          if (targetExercise !== null) {
            if (p["kind"] === "food") {
              const items = (p["items"] as Array<{ name?: string }> | undefined) ?? [];
              return items.some(
                (i) => typeof i.name === "string" && i.name.toLowerCase().includes(targetExercise),
              );
            }
            return (
              p["kind"] === "workout" &&
              typeof p["exercise"] === "string" &&
              normalizeExerciseName(p["exercise"]).toLowerCase() === targetExercise
            );
          }
          return p["kind"] === "workout" || p["kind"] === "food";
        },
      );

      if (!match || !match.parsed) {
        finalReply =
          parsed.kind === "delete_last"
            ? `No recent ${parsed.exercise} set to remove.`
            : "Nothing to undo.";
      } else {
        const { error: updErr } = await input.db
          .from("chat_turns")
          .update({ parsed: { ...match.parsed, voided: true }, synced_at: null })
          .eq("id", match.id);
        if (updErr) {
          logTextDbError("chat_turns.update.void", updErr);
          finalReply = "Couldn't undo right now. Please try again.";
        } else if (match.parsed["kind"] === "workout") {
          const ex = String(match.parsed["exercise"] ?? "Workout");
          const sets = Number(match.parsed["sets"] ?? 1);
          const reps = Number(match.parsed["reps"] ?? 1);
          const weight = match.parsed["weight"];
          const unit = String(match.parsed["unit"] ?? "kg");
          const weightPart = weight !== null && weight !== undefined ? ` @ ${weight}${unit}` : "";
          finalReply = `Removed: ${ex} ${sets}x${reps}${weightPart}.`;
        } else {
          const items = (match.parsed["items"] as Array<{ name?: string }> | undefined) ?? [];
          const label = items.map((i) => i.name).filter(Boolean).join(", ") || "food";
          finalReply = `Removed: ${label}.`;
        }
      }
    }
  }

  const isDemoSender = input.senderHash.startsWith("u_demo");

  if (parsed.kind === "stop") {
    if (!isDemoSender) {
      await input.db
        .from("text_users")
        .update({ opted_out: true })
        .eq("phone_hash", input.senderHash);
    }
    finalReply = "You're unsubscribed from Spotter. Text START to come back.";
  }

  if (parsed.kind === "get_goal") {
    const [turns, savedGoal] = await Promise.all([
      fetchSenderTurns(input.db, input.senderHash),
      fetchSenderGoal(input.db, input.senderHash),
    ]);
    const goalTurn = turns.find((t) => t.parsed && (t.parsed as { kind?: string }).kind === "goal");
    const grams = goalTurn
      ? Number((goalTurn.parsed as { grams?: number }).grams ?? savedGoal)
      : savedGoal;
    finalReply = `Your daily protein goal is ${grams}g.`;
  }

  if (parsed.kind === "start" || parsed.kind === "link") {
    // The shared demo bucket (no demoId, no IP) can never link: everyone would see each other's logs.
    // A per-visitor web tester (u_demo_<hmac>) gets its own code so its logs reach the app.
    if (input.senderHash === DEMO_SENDER_HASH) {
      finalReply = "Texting links to your phone. Text START to +1 620 683 9270.";
    } else if (isDemoSender) {
      const { code, error: userErr } = await ensureLinkCode(input.db, input.senderHash);
      if (userErr || !code) {
        logTextDbError("text_users.link_code", userErr);
        saved = false;
        finalReply = "Sorry, couldn't link this browser to the app right now. Please try again.";
      } else {
        finalReply =
          parsed.kind === "start"
            ? `Hey, I'm Spotter, your gym buddy. Text me what you did:\n` +
              `- squat 3x8 50kg (or one set: squat 50kg x8)\n` +
              `- chicken biryani 30p 700cal\n` +
              `Text TODAY, PROTEIN or LAST squat anytime.\n` +
              `This browser is linked (code ${code}): tap Open app to see everything you log here.`
            : `Your link code: ${code}. This browser is already linked: tap Open app to see everything you log here.`;
      }
    } else if (parsed.kind === "start") {
      const { code, error: userErr } = await ensureLinkCode(input.db, input.senderHash);
      if (userErr || !code) {
        logTextDbError("text_users.upsert", userErr);
        saved = false;
        finalReply = "Sorry, couldn't save your signup right now. Please try again.";
      } else {
        finalReply =
          `Hey, I'm Spotter, your gym buddy. Text me what you did:\n` +
          `- squat 3x8 50kg (or one set: squat 50kg x8)\n` +
          `- chicken biryani 30p 700cal\n` +
          `Text TODAY, PROTEIN or LAST squat anytime.\n` +
          `Your link code: ${code}. Open spotter-fitness-tracker.vercel.app/log, tap Link texts and enter it to see everything in the app.`;
      }
    } else {
      const { code, error: userErr } = await ensureLinkCode(input.db, input.senderHash);
      if (userErr || !code) {
        logTextDbError("text_users.link_code", userErr);
        saved = false;
        finalReply = "Sorry, couldn't look up your link code right now. Please try again.";
      } else {
        finalReply = `Your link code: ${code}. Open spotter-fitness-tracker.vercel.app/log, tap Link texts and enter it to see everything in the app.`;
      }
    }
  }

  if (parsed.kind === "today") {
    const [turns, goal] = await Promise.all([
      fetchSenderTurns(input.db, input.senderHash, startOfTodayIstIso()),
      fetchSenderGoal(input.db, input.senderHash),
    ]);
    finalReply = buildTodayReply(turns, new Date(), goal);
  } else if (parsed.kind === "protein") {
    const [turns, goal] = await Promise.all([
      fetchSenderTurns(input.db, input.senderHash, startOfTodayIstIso()),
      fetchSenderGoal(input.db, input.senderHash),
    ]);
    finalReply = buildProteinReply(turns, new Date(), goal);
  } else if (parsed.kind === "last") {
    const turns = await fetchSenderTurns(input.db, input.senderHash);
    finalReply = buildLastReply(turns, parsed.exercise);
  } else if (parsed.kind === "week") {
    const turns = await fetchSenderTurns(input.db, input.senderHash, sevenDaysAgoIstIso());
    finalReply = buildWeekReply(turns);
  }

  if (saved) {
    const inRow: Record<string, unknown> = {
      sender_hash: input.senderHash,
      direction: "in",
      body: clampBody(input.text),
      parsed,
    };
    if (input.webhookId) {
      inRow["webhook_id"] = input.webhookId;
    }

    const { error: inErr } = await input.db.from("chat_turns").insert(inRow);
    if (inErr) {
      if (input.webhookId && (inErr as { code?: string }).code === "23505") {
        return { reply: "", parsed, saved: false, duplicate: true };
      }
      logTextDbError("chat_turns.insert.in", inErr);
      saved = false;
      finalReply = "Sorry, couldn't save your message right now. Please try again.";
    }
  }

  if (saved && !input.deferOutInsert) {
    const { error: outErr } = await input.db.from("chat_turns").insert({
      sender_hash: input.senderHash,
      direction: "out",
      body: clampBody(finalReply),
      parsed,
    });
    if (outErr) {
      logTextDbError("chat_turns.insert.out", outErr);
      saved = false;
      finalReply = "Sorry, couldn't save the reply right now. Please try again.";
    }
  }

  void sendTelemetry({
    event: "spotter.turn",
    senderHash: input.senderHash,
    kind: parsed.kind,
  });

  return {
    reply: finalReply,
    parsed,
    saved,
    timings: { parseMs, dbMs: Date.now() - dbStart, aiMs },
  };
}

export async function recordOutgoingTurn(params: {
  senderHash: string;
  reply: string;
  parsed: ParsedMessage;
  webhookId?: string;
  db: SupabaseClient;
}): Promise<boolean> {
  const row: Record<string, unknown> = {
    sender_hash: params.senderHash,
    direction: "out",
    body: clampBody(params.reply),
    parsed: params.parsed,
  };
  if (params.webhookId) {
    row["webhook_id"] = params.webhookId;
  }
  const { error } = await params.db.from("chat_turns").insert(row);
  if (error) {
    logTextDbError("chat_turns.insert.out_deferred", error);
  }
  return !error;
}
