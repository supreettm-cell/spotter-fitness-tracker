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
  dl: "Deadlift",
  pulldown: "Lat pulldown",
  "lat pulldown": "Lat pulldown",
  curl: "Bicep curl",
  curls: "Bicep curl",
  pushup: "Push-up",
  pushups: "Push-up",
  "push-up": "Push-up",
  "push-ups": "Push-up",
};

const EXERCISE_BY_LOWER = new Map<string, string>(
  ALL_EXERCISES.map((name) => [name.toLowerCase(), name]),
);

export function normalizeExerciseName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, " ");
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

  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}
