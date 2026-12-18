export const MUSCLE_GROUPS = [
  "Chest",
  "Back",
  "Shoulders",
  "Biceps",
  "Triceps",
  "Legs",
  "Abs",
] as const;

export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

export const EXERCISES_BY_MUSCLE: Record<MuscleGroup, readonly string[]> = {
  Chest: [
    "Bench press",
    "Incline bench press",
    "Decline bench press",
    "Dumbbell press",
    "Incline dumbbell press",
    "Chest fly",
    "Pec deck",
    "Cable crossover",
    "Push-up",
    "Dips",
  ],
  Back: [
    "Deadlift",
    "Barbell row",
    "Lat pulldown",
    "Seated cable row",
    "Pull-up",
    "T-bar row",
    "Single-arm dumbbell row",
    "Face pull",
    "Straight-arm pulldown",
    "Hyperextension",
  ],
  Shoulders: [
    "Overhead press",
    "Dumbbell shoulder press",
    "Arnold press",
    "Lateral raise",
    "Front raise",
    "Rear delt fly",
    "Upright row",
    "Shrugs",
    "Cable lateral raise",
  ],
  Biceps: [
    "Bicep curl",
    "Hammer curl",
    "Preacher curl",
    "Concentration curl",
    "Incline dumbbell curl",
    "Cable curl",
    "EZ-bar curl",
    "Reverse curl",
  ],
  Triceps: [
    "Tricep pushdown",
    "Skull crusher",
    "Overhead tricep extension",
    "Close-grip bench press",
    "Tricep dips",
    "Rope pushdown",
    "Single-arm cable kickback",
    "Diamond push-up",
  ],
  Legs: [
    "Squat",
    "Leg press",
    "Romanian deadlift",
    "Lunge",
    "Leg extension",
    "Leg curl",
    "Calf raise",
    "Bulgarian split squat",
    "Goblet squat",
    "Hip thrust",
  ],
  Abs: [
    "Plank",
    "Hanging leg raise",
    "Cable crunch",
    "Russian twist",
    "Bicycle crunch",
    "Ab wheel rollout",
    "Mountain climber",
    "Sit-up",
  ],
};

export const ALL_EXERCISES: readonly string[] = MUSCLE_GROUPS.flatMap(
  (group) => EXERCISES_BY_MUSCLE[group],
);

const EXERCISE_ALIASES: Record<string, string> = {
  bench: "Bench press",
  ohp: "Overhead press",
  rdl: "Romanian deadlift",
  deadlfit: "Deadlift",
  dl: "Deadlift",
  pulldown: "Lat pulldown",
  "lat pulldown": "Lat pulldown",
  curl: "Bicep curl",
  curls: "Bicep curl",
  pushup: "Push-up",
  pushups: "Push-up",
  "push-up": "Push-up",
  "push-ups": "Push-up",
  pullup: "Pull-up",
  pullups: "Pull-up",
  "pull-up": "Pull-up",
  "pull-ups": "Pull-up",
  chinup: "Chin-up",
  chinups: "Chin-up",
  "chin-up": "Chin-up",
  "chin-ups": "Chin-up",
  "db curl": "Dumbbell curl",
  "db curls": "Dumbbell curl",
  dips: "Dips",
  sqaut: "Squat",
};

const EXERCISE_BY_LOWER = new Map<string, string>(
  ALL_EXERCISES.map((name) => [name.toLowerCase(), name]),
);

const LEADING_FILLER_RE = /^(?:if|of|off|the|a|an|my|some|at|for|with|on|did|done|do)\s+/i;

function stripLeadingFillers(raw: string): string {
  let cleaned = raw.trim().replace(/\s+/g, " ");
  while (LEADING_FILLER_RE.test(cleaned)) {
    cleaned = cleaned.replace(LEADING_FILLER_RE, "").trim();
  }
  return cleaned;
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0] ?? 0;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j] ?? 0;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min((dp[j] ?? 0) + 1, (dp[j - 1] ?? 0) + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n] ?? 0;
}

function normalizeTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\bchest\s+press\b/g, "bench press")
    .replace(/\bpull\s+down\b/g, "pulldown")
    .replace(/\bdb\b/g, "dumbbell")
    .replace(/-/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function wordDistance(a: string, b: string): number | null {
  if (a === b) return 0;
  const dist = editDistance(a, b);
  return dist <= 1 ? dist : null;
}

function fuzzyMatchExercise(cleaned: string): string | null {
  const queryTokens = normalizeTokens(cleaned);
  if (queryTokens.length === 0) return null;

  if (queryTokens.length === 1) {
    const q = queryTokens[0] ?? "";
    let bestAlias: string | null = null;
    let bestDist = Infinity;
    for (const [aliasKey, target] of Object.entries(EXERCISE_ALIASES)) {
      if (aliasKey.includes(" ")) continue;
      const d = wordDistance(q, aliasKey);
      if (d !== null && d < bestDist) {
        bestDist = d;
        bestAlias = target;
      }
    }
    if (bestAlias) return bestAlias;
  }

  let bestName: string | null = null;
  let bestScore = 0;

  for (const candidate of ALL_EXERCISES) {
    const candTokens = normalizeTokens(candidate);
    if (candTokens.length === 0) continue;
    const firstDist = wordDistance(queryTokens[0] ?? "", candTokens[0] ?? "");
    if (firstDist === null) continue;
    let matched = 0;
    let totalDist = 0;
    const used = new Set<number>();

    for (const q of queryTokens) {
      let bestIdx = -1;
      let bestD = Infinity;
      for (let idx = 0; idx < candTokens.length; idx++) {
        if (used.has(idx)) continue;
        const c = candTokens[idx] ?? "";
        const d = wordDistance(q, c);
        if (d !== null && d < bestD) {
          bestD = d;
          bestIdx = idx;
        }
      }
      if (bestIdx !== -1) {
        used.add(bestIdx);
        matched++;
        totalDist += bestD;
      }
    }

    if (matched === 0) continue;
    const denom = Math.max(queryTokens.length, candTokens.length);
    const coverage = matched / denom;
    if (coverage < 0.65) continue;

    const score = coverage - totalDist * 0.02;
    if (score > bestScore) {
      bestScore = score;
      bestName = candidate;
    }
  }

  return bestName;
}

export function normalizeExerciseName(raw: string): string {
  const cleaned = stripLeadingFillers(raw);
  if (!cleaned) return "";

  const lower = cleaned.toLowerCase();
  const alias = EXERCISE_ALIASES[lower];
  if (alias) return alias;

  const exact = EXERCISE_BY_LOWER.get(lower);
  if (exact) return exact;

  if (lower.endsWith("es")) {
    const noEs = lower.slice(0, -2);
    const matchEs = EXERCISE_ALIASES[noEs] ?? EXERCISE_BY_LOWER.get(noEs);
    if (matchEs) return matchEs;
  }

  if (lower.endsWith("s")) {
    const noS = lower.slice(0, -1);
    const matchS = EXERCISE_ALIASES[noS] ?? EXERCISE_BY_LOWER.get(noS);
    if (matchS) return matchS;
  }

  const fuzzy = fuzzyMatchExercise(cleaned);
  if (fuzzy) return fuzzy;

  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}
