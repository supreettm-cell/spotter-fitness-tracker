import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Dumbbell, Plus, Timer, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CenteredSpinner, Spinner } from "@/components/spinner";
import { EmptyState } from "@/components/empty-state";
import { useTrackerSession } from "@/components/tracker-session";
import { addWorkout, deleteWorkout, listTodayWorkouts } from "@/lib/tracker-store";

export const Route = createFileRoute("/_app/log")({
  head: () => ({
    meta: [
      { title: "Log — Spotter" },
      { name: "description", content: "Log today's sets, reps and weight." },
      { property: "og:title", content: "Log — Spotter" },
      { property: "og:description", content: "Log today's sets, reps and weight." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LogPage,
});

const workoutSchema = z.object({
  exercise_name: z.string().trim().min(1, "Add an exercise name").max(80),
  sets: z.coerce.number().int().min(1, "Sets must be at least 1").max(100),
  reps: z.coerce.number().int().min(1, "Reps must be at least 1").max(1000),
  weight_kg: z.coerce.number().min(0, "Weight can't be negative").max(1000),
});

const REST_PRESETS = [30, 60, 90, 120, 180] as const;
const DEFAULT_REST_SECONDS = 90;
const REST_DURATION_STORAGE_KEY = "spotter:rest_duration_seconds";

function getInitialRestDuration(): number {
  try {
    const saved = sessionStorage.getItem(REST_DURATION_STORAGE_KEY);
    if (saved) {
      const parsed = Number(saved);
      if (REST_PRESETS.includes(parsed as (typeof REST_PRESETS)[number])) {
        return parsed;
      }
    }
  } catch {
    // Ignore sessionStorage errors in restricted environments
  }
  return DEFAULT_REST_SECONDS;
}

function sanitizeWholeNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  return digits.replace(/^0+(?=\d)/, "");
}

function sanitizeDecimal(raw: string): string {
  let cleaned = raw.replace(/[^0-9.]/g, "");
  const dotIndex = cleaned.indexOf(".");
  if (dotIndex !== -1) {
    cleaned = cleaned.slice(0, dotIndex + 1) + cleaned.slice(dotIndex + 1).replace(/\./g, "");
  }
  if (!cleaned) return "";
  return cleaned.replace(/^0+(?=\d)/, "");
}

function formatRestTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function LogPage() {
  const qc = useQueryClient();
  const { status, storageMode, user } = useTrackerSession();
  const ready = status === "ready" && storageMode !== null;
  const mode = storageMode ?? "local";
  const workoutsKey = ["workouts", "today", mode, user?.id ?? "device"] as const;
  const [form, setForm] = useState({ exercise_name: "", sets: "", reps: "", weight_kg: "" });
  const [restDuration, setRestDuration] = useState<number>(getInitialRestDuration);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const endTimeRef = useRef<number | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  function clearTimerInterval() {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }

  function stopRestTimer() {
    clearTimerInterval();
    endTimeRef.current = null;
    setRemainingSeconds(null);
  }

  function startRestTimer(durationSeconds: number) {
    clearTimerInterval();
    const endTime = Date.now() + durationSeconds * 1000;
    endTimeRef.current = endTime;
    setRemainingSeconds(durationSeconds);

    intervalRef.current = setInterval(() => {
      if (endTimeRef.current === null) return;
      const nextRemaining = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
      if (nextRemaining <= 0) {
        clearTimerInterval();
        endTimeRef.current = null;
        setRemainingSeconds(null);
        toast.success("Rest complete — next set!");
        return;
      }
      setRemainingSeconds((prev) => (prev === nextRemaining ? prev : nextRemaining));
    }, 250);
  }

  function addThirtySeconds() {
    if (endTimeRef.current === null) return;
    endTimeRef.current += 30_000;
    const nextRemaining = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
    setRemainingSeconds(nextRemaining);
  }

  function selectRestDuration(seconds: number) {
    setRestDuration(seconds);
    try {
      sessionStorage.setItem(REST_DURATION_STORAGE_KEY, String(seconds));
    } catch {
      // Ignore sessionStorage errors in restricted environments
    }
  }

  useEffect(() => {
    return () => clearTimerInterval();
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: workoutsKey,
    enabled: ready,
    queryFn: () => listTodayWorkouts(mode),
  });

  const add = useMutation({
    mutationFn: (workout: z.infer<typeof workoutSchema>) => addWorkout(mode, workout),
    onSuccess: () => {
      setForm({ exercise_name: "", sets: "", reps: "", weight_kg: "" });
      toast.success("Set logged 💪");
      startRestTimer(restDuration);
      void qc.invalidateQueries({ queryKey: workoutsKey });
    },
    onError: (error) => toast.error(error.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteWorkout(mode, id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: workoutsKey }),
    onError: (error) => toast.error(error.message),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    const parsed = workoutSchema.safeParse(form);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check your entry");
      return;
    }
    add.mutate(parsed.data);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Log a lift</h1>
        <p className="text-muted-foreground">What did you hit today?</p>
      </div>

      <form onSubmit={onSubmit} className="space-y-4 rounded-3xl bg-card p-5">
        <div className="space-y-2">
          <Label htmlFor="exercise">Exercise</Label>
          <Input
            id="exercise"
            placeholder="Bench press"
            value={form.exercise_name}
            onChange={(event) => setForm({ ...form, exercise_name: event.target.value })}
            className="h-12 rounded-xl"
          />
        </div>
        <div className="grid grid-cols-3 gap-3">
          {(
            [
              ["sets", "Sets", "3", "numeric", sanitizeWholeNumber],
              ["reps", "Reps", "10", "numeric", sanitizeWholeNumber],
              ["weight_kg", "Weight (kg)", "60", "decimal", sanitizeDecimal],
            ] as const
          ).map(([key, label, placeholder, inputMode, sanitize]) => (
            <div key={key} className="space-y-2">
              <Label htmlFor={key}>{label}</Label>
              <Input
                id={key}
                type="text"
                inputMode={inputMode}
                pattern={inputMode === "numeric" ? "[0-9]*" : "[0-9]*\\.?[0-9]*"}
                placeholder={placeholder}
                value={form[key]}
                onChange={(event) => setForm({ ...form, [key]: sanitize(event.target.value) })}
                className="h-12 rounded-xl"
              />
            </div>
          ))}
        </div>
        <Button
          type="submit"
          disabled={!ready || add.isPending}
          className="h-12 w-full rounded-xl text-base font-bold shadow-glow"
        >
          {add.isPending ? (
            <Spinner className="size-5 text-primary-foreground" />
          ) : (
            <>
              <Plus className="size-5" /> Add workout
            </>
          )}
        </Button>
      </form>

      <section aria-label="Rest timer" className="space-y-3 rounded-3xl bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <Timer className="size-4 text-primary" />
            <span>Rest timer</span>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Rest duration presets">
            {REST_PRESETS.map((seconds) => {
              const selected = restDuration === seconds;
              return (
                <button
                  key={seconds}
                  type="button"
                  onClick={() => selectRestDuration(seconds)}
                  aria-pressed={selected}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {seconds}s
                </button>
              );
            })}
          </div>
        </div>

        {remainingSeconds !== null && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-secondary/60 px-4 py-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Resting</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-primary">
                {formatRestTime(remainingSeconds)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={addThirtySeconds}
                className="rounded-xl font-semibold"
              >
                +30s
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={stopRestTimer}
                className="rounded-xl font-semibold text-muted-foreground hover:text-foreground"
              >
                Skip
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Today</h2>
        {!ready || isLoading ? (
          <CenteredSpinner />
        ) : !data || data.length === 0 ? (
          <EmptyState
            icon={<Dumbbell className="size-8" />}
            title="No lifts yet today"
            hint="Log your first set above and it'll show up here."
          />
        ) : (
          <ul className="space-y-2">
            {data.map((workout) => (
              <li
                key={workout.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-card p-4"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold">{workout.exercise_name}</p>
                  <p className="text-sm text-muted-foreground">
                    {workout.sets} × {workout.reps} @{" "}
                    <span className="font-semibold text-primary">
                      {Number(workout.weight_kg)} kg
                    </span>
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${workout.exercise_name}`}
                  disabled={remove.isPending && remove.variables === workout.id}
                  onClick={() => remove.mutate(workout.id)}
                  className="shrink-0 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
