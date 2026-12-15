import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Copy, Dumbbell, Minus, Play, Plus, Timer, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CenteredSpinner, Spinner } from "@/components/spinner";
import { EmptyState } from "@/components/empty-state";
import { useTrackerSession } from "@/components/tracker-session";
import { addWorkoutRows, deleteWorkout, listAllWorkouts, type Workout } from "@/lib/tracker-store";
import {
  addDays,
  copySetsToDay,
  dayKey,
  expandSets,
  previousDayKey,
  rowsOnDay,
  SPLITS,
  startOfDay,
  timestampForDay,
} from "@/lib/workout-log";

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

type Screen = { kind: "day" } | { kind: "picker" } | { kind: "logger"; exercise: string };

function dayLabel(day: Date) {
  const today = startOfDay(new Date());
  const diff = Math.round((startOfDay(day).getTime() - today.getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === -1) return "Yesterday";
  if (diff === 1) return "Tomorrow";
  return day.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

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
  const key = ["workouts", "all", mode, user?.id ?? "device"] as const;
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [screen, setScreen] = useState<Screen>({ kind: "day" });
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

  const { data: rows = [], isLoading } = useQuery({ queryKey: key, enabled: ready, queryFn: () => listAllWorkouts(mode) });
  const selectedKey = dayKey(day);
  const dayRows = useMemo(() => rowsOnDay(rows, selectedKey), [rows, selectedKey]);

  const add = useMutation({
    mutationFn: (input: Parameters<typeof addWorkoutRows>[1]) => addWorkoutRows(mode, input),
    onSuccess: () => {
      startRestTimer(restDuration);
      void qc.invalidateQueries({ queryKey: ["workouts"] });
    },
    onError: (error) => toast.error(error.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteWorkout(mode, id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["workouts"] }),
    onError: (error) => toast.error(error.message),
  });

  function copyPreviousWorkout() {
    const prev = previousDayKey(rows, selectedKey);
    if (!prev) { toast.error("No earlier workout to copy"); return; }
    add.mutate(copySetsToDay(expandSets(rowsOnDay(rows, prev)), day), { onSuccess: () => toast.success("Workout copied 💪") });
  }

  if (screen.kind === "picker") {
    const known = new Set<string>(SPLITS.flatMap((s) => [...s.exercises]));
    const others = [...new Set(rows.map((r) => r.exercise_name))].filter((n) => !known.has(n));
    const groups = [...SPLITS.map((s) => ({ name: s.name, exercises: [...s.exercises] })), ...(others.length ? [{ name: "Other", exercises: others }] : [])];
    return (
      <div className="space-y-5">
        <BackHeader title="Pick an exercise" onBack={() => setScreen({ kind: "day" })} />
        {groups.map((g) => (
          <section key={g.name} className="space-y-2">
            <h2 className="text-sm font-bold uppercase tracking-wide text-primary">{g.name}</h2>
            <ul className="overflow-hidden rounded-2xl bg-card">
              {g.exercises.map((name) => (
                <li key={name} className="border-b border-border last:border-0">
                  <button type="button" onClick={() => setScreen({ kind: "logger", exercise: name })} className="flex w-full items-center justify-between px-4 py-3 text-left font-semibold">
                    {name} <ChevronRight className="size-4 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }

  if (screen.kind === "logger") {
    return (
      <ExerciseLogger
        exercise={screen.exercise}
        day={day}
        rows={rows}
        saving={add.isPending}
        onBack={() => setScreen({ kind: "day" })}
        onAdd={(input, msg) => add.mutate(input, { onSuccess: () => toast.success(msg) })}
        onDelete={(id) => remove.mutate(id)}
        restDuration={restDuration}
        remainingSeconds={remainingSeconds}
        onSelectRestDuration={selectRestDuration}
        onAddThirtySeconds={addThirtySeconds}
        onStopRestTimer={stopRestTimer}
      />
    );
  }

  const byExercise = new Map<string, Workout[]>();
  for (const r of dayRows) byExercise.set(r.exercise_name, [...(byExercise.get(r.exercise_name) ?? []), r]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-3xl bg-card p-2">
        <Button variant="ghost" size="icon" aria-label="Previous day" onClick={() => setDay(addDays(day, -1))}>
          <ChevronLeft className="size-6" />
        </Button>
        <h1 className="truncate text-center text-2xl font-bold">{dayLabel(day)}</h1>
        <Button variant="ghost" size="icon" aria-label="Next day" onClick={() => setDay(addDays(day, 1))}>
          <ChevronRight className="size-6" />
        </Button>
      </div>

      {!ready || isLoading ? (
        <CenteredSpinner />
      ) : dayRows.length === 0 ? (
        <div className="space-y-4">
          <EmptyState icon={<Dumbbell className="size-8" />} title="No sets logged" hint="Start fresh or repeat your last session." />
          <Button onClick={() => setScreen({ kind: "picker" })} className="h-12 w-full rounded-xl text-base font-bold shadow-glow">
            <Play className="size-5" /> Start workout
          </Button>
          <Button variant="secondary" onClick={copyPreviousWorkout} disabled={add.isPending} className="h-12 w-full rounded-xl text-base font-bold">
            {add.isPending ? <Spinner className="size-5" /> : <><Copy className="size-5" /> Copy previous workout</>}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {[...byExercise.entries()].map(([name, list]) => (
            <button key={name} type="button" onClick={() => setScreen({ kind: "logger", exercise: name })} className="block w-full rounded-2xl bg-card p-4 text-left">
              <p className="font-semibold">{name}</p>
              <p className="text-sm text-muted-foreground">
                {expandSets(list).map((s) => `${s.weight_kg} kg × ${s.reps}`).join(" · ")}
              </p>
            </button>
          ))}
          <Button onClick={() => setScreen({ kind: "picker" })} className="h-12 w-full rounded-xl text-base font-bold shadow-glow">
            <Plus className="size-5" /> Add exercise
          </Button>
        </div>
      )}
    </div>
  );
}

function BackHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
      <Button variant="ghost" size="icon" aria-label="Back" onClick={onBack}>
        <ChevronLeft className="size-6" />
      </Button>
      <h1 className="truncate text-2xl font-bold">{title}</h1>
    </div>
  );
}

function Stepper({
  label,
  value,
  step,
  allowDecimal = true,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  allowDecimal?: boolean;
  onChange: (v: number) => void;
}) {
  const [text, setText] = useState(() => String(value));

  useEffect(() => {
    const parsed = Number(text);
    if (text === "" && value === 0) return;
    if (parsed !== value) {
      setText(String(value));
    }
  }, [value]);

  function handleTextChange(raw: string) {
    const cleaned = allowDecimal ? sanitizeDecimal(raw) : sanitizeWholeNumber(raw);
    setText(cleaned);
    onChange(cleaned === "" ? 0 : Math.max(0, Number(cleaned) || 0));
  }

  return (
    <div className="space-y-2">
      <p className="text-center text-sm font-semibold text-muted-foreground">{label}</p>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
        <Button type="button" variant="secondary" aria-label={`Decrease ${label}`} onClick={() => onChange(Math.max(0, +(value - step).toFixed(2)))} className="size-14 rounded-2xl">
          <Minus className="size-6" />
        </Button>
        <Input
          aria-label={label}
          type="text"
          inputMode={allowDecimal ? "decimal" : "numeric"}
          pattern={allowDecimal ? "[0-9]*\\.?[0-9]*" : "[0-9]*"}
          value={text}
          onChange={(e) => handleTextChange(e.target.value)}
          className="h-14 rounded-2xl text-center font-display text-2xl font-bold"
        />
        <Button type="button" variant="secondary" aria-label={`Increase ${label}`} onClick={() => onChange(+(value + step).toFixed(2))} className="size-14 rounded-2xl">
          <Plus className="size-6" />
        </Button>
      </div>
    </div>
  );
}

function ExerciseLogger(props: {
  exercise: string;
  day: Date;
  rows: Workout[];
  saving: boolean;
  onBack: () => void;
  onAdd: (input: Parameters<typeof addWorkoutRows>[1], message: string) => void;
  onDelete: (id: string) => void;
  restDuration: number;
  remainingSeconds: number | null;
  onSelectRestDuration: (seconds: number) => void;
  onAddThirtySeconds: () => void;
  onStopRestTimer: () => void;
}) {
  const { exercise, day, rows, restDuration, remainingSeconds, onSelectRestDuration, onAddThirtySeconds, onStopRestTimer } = props;
  const key = dayKey(day);
  const sets = expandSets(rowsOnDay(rows, key, exercise));
  const last = sets[sets.length - 1];
  const [weight, setWeight] = useState(last?.weight_kg ?? 20);
  const [reps, setReps] = useState(last?.reps ?? 10);

  function save() {
    if (reps < 1) { toast.error("Reps must be at least 1"); return; }
    props.onAdd([{ exercise_name: exercise, sets: 1, reps, weight_kg: weight, created_at: timestampForDay(day).toISOString() }], "Set saved 💪");
  }

  function copyPrevious() {
    const prev = previousDayKey(rows, key, exercise);
    if (!prev) { toast.error("No earlier sets for this exercise"); return; }
    props.onAdd(copySetsToDay(expandSets(rowsOnDay(rows, prev, exercise)), day), "Sets copied");
  }

  return (
    <div className="space-y-6">
      <BackHeader title={exercise} onBack={props.onBack} />
      <div className="space-y-5 rounded-3xl bg-card p-5">
        <Stepper label="Weight (kg)" value={weight} step={2.5} allowDecimal onChange={setWeight} />
        <Stepper label="Reps" value={reps} step={1} allowDecimal={false} onChange={setReps} />
        <div className="grid grid-cols-2 gap-3">
          <Button onClick={save} disabled={props.saving} className="h-12 rounded-xl text-base font-bold shadow-glow">
            {props.saving ? <Spinner className="size-5 text-primary-foreground" /> : "Save"}
          </Button>
          <Button variant="secondary" onClick={() => { setWeight(0); setReps(0); }} className="h-12 rounded-xl text-base font-bold">
            Clear
          </Button>
        </div>
        <Button variant="outline" onClick={copyPrevious} disabled={props.saving} className="h-11 w-full rounded-xl">
          <Copy className="size-4" /> Copy previous sets
        </Button>
      </div>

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
                  onClick={() => onSelectRestDuration(seconds)}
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
                onClick={onAddThirtySeconds}
                className="rounded-xl font-semibold"
              >
                +30s
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onStopRestTimer}
                className="rounded-xl font-semibold text-muted-foreground hover:text-foreground"
              >
                Skip
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Sets</h2>
        {sets.length === 0 ? (
          <EmptyState icon={<Dumbbell className="size-8" />} title="No sets yet" hint="Dial in weight and reps, then hit Save." />
        ) : (
          <ol className="space-y-2">
            {sets.map((s, i) => (
              <li key={`${s.rowId}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-card px-4 py-3">
                <p className="font-semibold">
                  <span className="text-muted-foreground">{i + 1}.</span> <span className="text-primary">{s.weight_kg} kg</span> × {s.reps}
                </p>
                <Button variant="ghost" size="icon" aria-label={`Delete set ${i + 1}`} onClick={() => props.onDelete(s.rowId)} className="shrink-0 text-muted-foreground hover:text-destructive">
                  <Trash2 className="size-5" />
                </Button>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
