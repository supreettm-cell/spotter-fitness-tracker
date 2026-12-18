import { useEffect, useState } from "react";

export type ActiveWorkoutSession = {
  planId: string;
  planName: string;
  dayIndex: number;
  dayName: string;
  startedAt: string;
  exercisesDone: string[];
};

const ACTIVE_SESSION_KEY_PREFIX = "spotter.active-workout.";
const SESSION_EVENT = "spotter:active-session-changed";

export function activeSessionKey(userId?: string | null): string {
  return `${ACTIVE_SESSION_KEY_PREFIX}${userId || "guest"}`;
}

function notifySessionChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SESSION_EVENT));
  }
}

export function getActiveWorkoutSession(userId?: string | null): ActiveWorkoutSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(activeSessionKey(userId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const obj = parsed as Record<string, unknown>;
    if (
      typeof obj["planId"] !== "string" ||
      typeof obj["dayIndex"] !== "number" ||
      !Number.isInteger(obj["dayIndex"]) ||
      obj["dayIndex"] < 0 ||
      typeof obj["startedAt"] !== "string"
    ) {
      return null;
    }
    return {
      planId: obj["planId"],
      planName: typeof obj["planName"] === "string" ? obj["planName"] : "Workout",
      dayIndex: obj["dayIndex"],
      dayName: typeof obj["dayName"] === "string" ? obj["dayName"] : `Day ${obj["dayIndex"] + 1}`,
      startedAt: obj["startedAt"],
      exercisesDone: Array.isArray(obj["exercisesDone"])
        ? obj["exercisesDone"].filter((item): item is string => typeof item === "string")
        : [],
    };
  } catch {
    return null;
  }
}

export function saveActiveWorkoutSession(
  session: ActiveWorkoutSession,
  userId?: string | null,
): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(activeSessionKey(userId), JSON.stringify(session));
  notifySessionChange();
}

export function markExerciseDoneInSession(
  exerciseName: string,
  userId?: string | null,
): ActiveWorkoutSession | null {
  const current = getActiveWorkoutSession(userId);
  if (!current) return null;
  if (current.exercisesDone.includes(exerciseName)) return current;
  const updated: ActiveWorkoutSession = {
    ...current,
    exercisesDone: [...current.exercisesDone, exerciseName],
  };
  saveActiveWorkoutSession(updated, userId);
  return updated;
}

export function clearActiveWorkoutSession(userId?: string | null): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(activeSessionKey(userId));
  notifySessionChange();
}

export function useActiveWorkoutSession(userId?: string | null): ActiveWorkoutSession | null {
  const [session, setSession] = useState<ActiveWorkoutSession | null>(() =>
    getActiveWorkoutSession(userId),
  );

  useEffect(() => {
    const sync = () => setSession(getActiveWorkoutSession(userId));
    sync();
    window.addEventListener(SESSION_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SESSION_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [userId]);

  return session;
}
