import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, Dumbbell, Minus, Play, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { LinkTextsButton } from "@/components/link-texts-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CenteredSpinner, Spinner } from "@/components/spinner";
import { EmptyState } from "@/components/empty-state";
import { useTrackerSession } from "@/components/tracker-session";
import { useRestTimer } from "@/components/rest-timer";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { sanitizeDecimal, sanitizeWholeNumber } from "@/lib/number-input";
import { EXERCISES_BY_MUSCLE, MUSCLE_GROUPS, type MuscleGroup } from "@/lib/exercises";
import { addWorkoutRows, deleteWorkout, deleteWorkouts, getActivePlan, listAllWorkouts, type Workout } from "@/lib/tracker-store";
import {
  clearActiveWorkoutSession,
  markExerciseDoneInSession,
  saveActiveWorkoutSession,
  useActiveWorkoutSession,
} from "@/lib/workout-session";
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
  // planDay: index of the active plan's day opened with "Start this workout".
  validateSearch: (search: Record<string, unknown>): { planDay?: number } => {
    const raw = search["planDay"];
    const value = typeof raw === "number" ? raw : typeof raw === "string" && raw !== "" ? Number(raw) : NaN;
    return Number.isInteger(value) && value >= 0 ? { planDay: value } : {};
  },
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

function LogPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { status, storageMode, user } = useTrackerSession();
  const ready = status === "ready" && storageMode !== null;
  const mode = storageMode ?? "local";
  const key = ["workouts", "all", mode, user?.id ?? "device"] as const;
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [screen, setScreen] = useState<Screen>({ kind: "day" });
  const [expandedExercises, setExpandedExercises] = useState<Record<string, boolean>>({});
  const { startTimer } = useRestTimer();
  const { planDay: searchPlanDay } = Route.useSearch();
  const activeSession = useActiveWorkoutSession(user?.id);
  const planDay = searchPlanDay ?? activeSession?.dayIndex;
  const { data: plan } = useQuery({
    queryKey: ["user_plans", "active", mode, user?.id ?? "device"] as const,
    enabled: ready && planDay !== undefined,
    queryFn: () => getActivePlan(mode),
  });
  const planned = planDay !== undefined ? plan?.days[planDay] : undefined;

  const endingSessionRef = useRef(false);

  useEffect(() => {
    if (endingSessionRef.current) return;
    if (!ready || planDay === undefined || !plan || !planned) return;
    if (
      activeSession &&
      activeSession.planId === plan.id &&
      activeSession.dayIndex === planDay
    ) {
      return;
    }
    saveActiveWorkoutSession(
      {
        planId: plan.id,
        planName: plan.name,
        dayIndex: planDay,
        dayName: planned.name,
        startedAt: new Date().toISOString(),
        exercisesDone: [],
      },
      user?.id,
    );
  }, [ready, planDay, plan, planned, activeSession, user?.id]);

  // Drop ?planDay first, then clear the session: clearing while the URL still
  // carries planDay made the effect above start the same workout again.
  async function endActiveSession(action: "finish" | "discard") {
    endingSessionRef.current = true;
    try {
      await navigate({ to: "/log", search: {}, replace: true });
      clearActiveWorkoutSession(user?.id);
      toast.success(action === "finish" ? "Workout finished!" : "Workout discarded");
    } finally {
      endingSessionRef.current = false;
    }
  }

  function toggleExercise(name: string) {
    setExpandedExercises((prev) => ({
      ...prev,
      [name]: !(prev[name] ?? true),
    }));
  }

  const { data: rows = [], isLoading } = useQuery({ queryKey: key, enabled: ready, queryFn: () => listAllWorkouts(mode) });
  const selectedKey = dayKey(day);
  const dayRows = useMemo(() => rowsOnDay(rows, selectedKey), [rows, selectedKey]);

  const add = useMutation({
    mutationFn: (input: Parameters<typeof addWorkoutRows>[1]) => addWorkoutRows(mode, input),
    onSuccess: (_data, variables) => {
      startTimer();
      if (activeSession && variables[0]) {
        markExerciseDoneInSession(variables[0].exercise_name, user?.id);
      }
      void qc.invalidateQueries({ queryKey: ["workouts"] });
    },
    onError: (error) => toast.error(error.message),
  });
  function showUndoToast(label: string, deletedRows: Workout[]) {
    if (deletedRows.length === 0) return;
    toast.success(label, {
      duration: 6000,
      action: {
        label: "Undo",
        onClick: () => {
          add.mutate(
            deletedRows.map((r) => ({
              exercise_name: r.exercise_name,
              sets: r.sets,
              reps: r.reps,
              weight_kg: r.weight_kg,
              created_at: r.created_at,
            })),
          );
        },
      },
    });
  }

  const remove = useMutation({
    mutationFn: (id: string) => deleteWorkout(mode, id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["workouts"] });
      const prev = qc.getQueriesData<Workout[]>({ queryKey: ["workouts"] });
      qc.setQueriesData<Workout[]>({ queryKey: ["workouts"] }, (old) =>
        old ? old.filter((r) => r.id !== id) : old,
      );
      return { prev, deleted: rows.filter((r) => r.id === id) };
    },
    onSuccess: (_data, _id, ctx) => {
      if (ctx?.deleted) showUndoToast("Set deleted", ctx.deleted);
      void qc.invalidateQueries({ queryKey: ["workouts"] });
    },
    onError: (error, _id, ctx) => {
      if (ctx?.prev) {
        for (const [key, data] of ctx.prev) qc.setQueryData(key, data);
      }
      toast.error(error.message);
    },
  });

  const removeExercise = useMutation({
    mutationFn: (ids: string[]) => deleteWorkouts(mode, ids),
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: ["workouts"] });
      const idSet = new Set(ids);
      const prev = qc.getQueriesData<Workout[]>({ queryKey: ["workouts"] });
      qc.setQueriesData<Workout[]>({ queryKey: ["workouts"] }, (old) =>
        old ? old.filter((r) => !idSet.has(r.id)) : old,
      );
      return { prev, deleted: rows.filter((r) => idSet.has(r.id)) };
    },
    onSuccess: (_data, _ids, ctx) => {
      if (ctx?.deleted) showUndoToast("Exercise deleted", ctx.deleted);
      void qc.invalidateQueries({ queryKey: ["workouts"] });
    },
    onError: (error, _ids, ctx) => {
      if (ctx?.prev) {
        for (const [key, data] of ctx.prev) qc.setQueryData(key, data);
      }
      toast.error(error.message);
    },
  });

  const removeDay = useMutation({
    mutationFn: (ids: string[]) => deleteWorkouts(mode, ids),
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: ["workouts"] });
      const idSet = new Set(ids);
      const prev = qc.getQueriesData<Workout[]>({ queryKey: ["workouts"] });
      qc.setQueriesData<Workout[]>({ queryKey: ["workouts"] }, (old) =>
        old ? old.filter((r) => !idSet.has(r.id)) : old,
      );
      return { prev, deleted: rows.filter((r) => idSet.has(r.id)) };
    },
    onSuccess: (_data, _ids, ctx) => {
      if (ctx?.deleted) showUndoToast("Workout deleted", ctx.deleted);
      void qc.invalidateQueries({ queryKey: ["workouts"] });
    },
    onError: (error, _ids, ctx) => {
      if (ctx?.prev) {
        for (const [key, data] of ctx.prev) qc.setQueryData(key, data);
      }
      toast.error(error.message);
    },
  });

  function copyPreviousWorkout() {
    const prev = previousDayKey(rows, selectedKey);
    if (!prev) { toast.error("No earlier workout to repeat"); return; }
    add.mutate(copySetsToDay(expandSets(rowsOnDay(rows, prev)), day), { onSuccess: () => toast.success("Last workout added 💪") });
  }

  if (screen.kind === "picker") {
    return (
      <ExercisePicker
        onBack={() => setScreen({ kind: "day" })}
        onSelect={(exercise) => setScreen({ kind: "logger", exercise })}
      />
    );
  }

  if (screen.kind === "logger") {
    return (
      <ExerciseLogger
        exercise={screen.exercise}
        day={day}
        rows={rows}
        saving={add.isPending}
        defaultReps={planned?.exercises.find((e) => e.name === screen.exercise)?.reps}
        onBack={() => setScreen({ kind: "day" })}
        onAdd={(input, msg) => add.mutate(input, { onSuccess: () => toast.success(msg) })}
        onDelete={(id) => remove.mutate(id)}
      />
    );
  }

  const byExercise = new Map<string, Workout[]>();
  for (const r of dayRows) byExercise.set(r.exercise_name, [...(byExercise.get(r.exercise_name) ?? []), r]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <LinkTextsButton mode={mode} ready={ready} />
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-3xl bg-card p-2">
        <Button variant="ghost" size="icon" aria-label="Previous day" onClick={() => setDay(addDays(day, -1))}>
          <ChevronLeft className="size-6" />
        </Button>
        <h1 className="truncate text-center text-2xl font-bold">{dayLabel(day)}</h1>
        <Button variant="ghost" size="icon" aria-label="Next day" onClick={() => setDay(addDays(day, 1))}>
          <ChevronRight className="size-6" />
        </Button>
      </div>

      {ready && planned && planned.exercises.length > 0 && (
        <section aria-label="Today's plan" className="space-y-3 rounded-3xl border border-primary/60 bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wide text-primary">From your plan</p>
              <h2 className="truncate text-lg font-bold">{planned.name}</h2>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => endActiveSession("discard")}
                className="min-h-[44px] px-2.5 text-xs text-muted-foreground hover:text-destructive"
              >
                Discard
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => endActiveSession("finish")}
                className="min-h-[44px] rounded-xl px-3 text-xs font-bold"
              >
                Finish
              </Button>
            </div>
          </div>
          <ul className="space-y-1.5">
            {planned.exercises.map((e, i) => {
              const done = expandSets(dayRows.filter((r) => r.exercise_name === e.name)).length;
              return (
                <li key={`${e.name}-${i}`}>
                  <button
                    type="button"
                    onClick={() => setScreen({ kind: "logger", exercise: e.name })}
                    className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-xl bg-background/50 px-3 py-2.5 text-left text-sm"
                  >
                    <span className="truncate font-semibold">{e.name}</span>
                    <span className={done >= e.sets ? "shrink-0 font-bold tabular-nums text-primary" : "shrink-0 font-semibold tabular-nums text-muted-foreground"}>
                      {done}/{e.sets} sets x {e.reps}
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!ready || isLoading ? (
        <CenteredSpinner />
      ) : dayRows.length === 0 ? (
        activeSession ? null : (
          <div className="space-y-4">
            <EmptyState icon={<Dumbbell className="size-8" />} title="No sets logged" hint="Start fresh or repeat your last session." />
            <Button onClick={() => setScreen({ kind: "picker" })} className="h-12 w-full rounded-xl text-base font-bold shadow-glow">
              <Play className="size-5" /> Start workout
            </Button>
            {previousDayKey(rows, selectedKey) && (
              <Button variant="secondary" onClick={copyPreviousWorkout} disabled={add.isPending} className="h-12 w-full rounded-xl text-base font-bold">
                {add.isPending ? <Spinner className="size-5" /> : <><RotateCcw className="size-5" /> Repeat last workout</>}
              </Button>
            )}
          </div>
        )
      ) : (
        <div className="space-y-3 pb-4">
          {[...byExercise.entries()].map(([name, list]) => {
            const sets = expandSets(list);
            const isExpanded = expandedExercises[name] ?? true;
            const topSet = sets.reduce((best, cur) =>
              cur.weight_kg > best.weight_kg || (cur.weight_kg === best.weight_kg && cur.reps > best.reps)
                ? cur
                : best,
            );
            return (
              <div
                key={name}
                className="rounded-2xl border border-border/80 bg-card p-4 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setScreen({ kind: "logger", exercise: name })}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <p className="truncate font-display text-base font-semibold tracking-tight text-foreground">
                        {name}
                      </p>
                      <span className="shrink-0 rounded-full bg-primary/12 px-2.5 py-0.5 text-xs font-bold text-primary tabular-nums">
                        {sets.length} {sets.length === 1 ? "set" : "sets"}
                      </span>
                    </div>
                    {!isExpanded && (
                      <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                        Top: {topSet.weight_kg} kg × {topSet.reps}
                      </p>
                    )}
                  </button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete exercise ${name}`}
                        title="Delete exercise"
                        className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          All {sets.length} {sets.length === 1 ? "set" : "sets"} of {name} for {dayLabel(day)} will be removed.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => removeExercise.mutate(Array.from(new Set(sets.map((s) => s.rowId))))}
                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                          Delete exercise
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => toggleExercise(name)}
                    aria-expanded={isExpanded}
                    aria-label={isExpanded ? `Collapse ${name}` : `Expand ${name}`}
                    className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
                  >
                    {isExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                  </Button>
                </div>
                {isExpanded && (
                  <div className="mt-3 space-y-1.5 border-t border-border/60 pt-2.5">
                    {sets.map((s, idx) => (
                      <div
                        key={`${s.rowId}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-xl bg-background/50 px-3 py-1.5 text-sm"
                      >
                        <span className="text-xs font-semibold tracking-wide text-muted-foreground">
                          Set {idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold tabular-nums text-foreground">
                            {s.weight_kg} kg × {s.reps}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${name} set ${idx + 1}`}
                            onClick={() => remove.mutate(s.rowId)}
                            className="size-7 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" disabled={removeDay.isPending} className="h-11 w-full rounded-xl text-muted-foreground hover:text-destructive">
                <Trash2 className="size-4" /> Delete workout
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this workout?</AlertDialogTitle>
                <AlertDialogDescription>
                  All {expandSets(dayRows).length} sets logged for {dayLabel(day)} will be removed. This can't be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => removeDay.mutate(dayRows.map((r) => r.id))}>Delete</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <div className="sticky bottom-20 z-10 pt-2">
            <Button
              onClick={() => setScreen({ kind: "picker" })}
              className="h-12 w-full rounded-xl text-base font-bold shadow-glow transition-transform active:scale-[0.99]"
            >
              <Plus className="size-5" /> Add exercise
            </Button>
          </div>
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
  defaultReps: number | undefined;
  onBack: () => void;
  onAdd: (input: Parameters<typeof addWorkoutRows>[1], message: string) => void;
  onDelete: (id: string) => void;
}) {
  const { exercise, day, rows } = props;
  const key = dayKey(day);
  const sets = expandSets(rowsOnDay(rows, key, exercise));
  const last = sets[sets.length - 1];
  const [weight, setWeight] = useState(last?.weight_kg ?? 20);
  const [reps, setReps] = useState(last?.reps ?? props.defaultReps ?? 10);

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


function ExercisePicker({
  onBack,
  onSelect,
}: {
  onBack: () => void;
  onSelect: (exercise: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [selectedMuscle, setSelectedMuscle] = useState<"All" | MuscleGroup>("All");
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState("");

  const query = search.trim().toLowerCase();
  const visibleGroups = MUSCLE_GROUPS.filter(
    (g) => selectedMuscle === "All" || g === selectedMuscle,
  )
    .map((group) => ({
      group,
      exercises: EXERCISES_BY_MUSCLE[group].filter((name) =>
        name.toLowerCase().includes(query),
      ),
    }))
    .filter((entry) => entry.exercises.length > 0);

  function submitCustom(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = customName.trim();
    if (!trimmed) return;
    onSelect(trimmed);
  }

  return (
    <div className="space-y-4">
      <BackHeader title="Pick an exercise" onBack={onBack} />

      <div className="space-y-3">
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search exercises..."
          aria-label="Search exercises"
          className="h-11 rounded-xl bg-card"
        />

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {(["All", ...MUSCLE_GROUPS] as const).map((muscle) => {
            const active = selectedMuscle === muscle;
            return (
              <button
                key={muscle}
                type="button"
                onClick={() => setSelectedMuscle(muscle)}
                className={
                  active
                    ? "min-h-[44px] shrink-0 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground"
                    : "min-h-[44px] shrink-0 rounded-xl border border-border/80 bg-card px-3.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
                }
              >
                {muscle}
              </button>
            );
          })}
        </div>
      </div>

      {!customOpen ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => setCustomOpen(true)}
          className="min-h-[44px] w-full rounded-xl text-sm font-semibold"
        >
          <Plus className="size-4" /> Custom exercise
        </Button>
      ) : (
        <form onSubmit={submitCustom} className="flex gap-2 rounded-2xl border border-border/80 bg-card p-3">
          <Input
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="Type exercise name"
            aria-label="Custom exercise name"
            autoFocus
            className="h-11 flex-1 rounded-xl"
          />
          <Button type="submit" disabled={!customName.trim()} className="min-h-[44px] rounded-xl px-4 font-bold">
            Add
          </Button>
        </form>
      )}

      {visibleGroups.length === 0 ? (
        <p className="rounded-2xl border border-border/80 bg-card p-4 text-center text-sm text-muted-foreground">
          No matching exercises. Try Custom exercise above.
        </p>
      ) : (
        visibleGroups.map(({ group, exercises }) => (
          <section key={group} className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wide text-primary">{group}</h2>
            <ul className="overflow-hidden rounded-2xl border border-border/80 bg-card">
              {exercises.map((name) => (
                <li key={name} className="border-b border-border/60 last:border-0">
                  <button
                    type="button"
                    onClick={() => onSelect(name)}
                    className="flex min-h-[44px] w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold transition-colors hover:bg-muted/40"
                  >
                    <span>{name}</span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
