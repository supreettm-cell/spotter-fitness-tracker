/** ISO timestamp for local midnight today, used to filter "today's" rows. */
export function startOfTodayISO(now: Date = new Date()): string {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

/** Percent of goal reached, clamped to 0–100. */
export function goalPercent(total: number, goal: number): number {
  if (goal <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((total / goal) * 100)));
}
