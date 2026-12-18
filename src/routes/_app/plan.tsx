import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { clearActiveWorkoutSession } from "@/lib/workout-session";
import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CenteredSpinner, Spinner } from "@/components/spinner";
import { useTrackerSession } from "@/components/tracker-session";
import { sanitizeWholeNumber } from "@/lib/number-input";
import { EXERCISES_BY_MUSCLE, MUSCLE_GROUPS, type MuscleGroup } from "@/lib/exercises";
import { nextDayIndex, STARTER_PLANS, type PlanDay, type PlanExercise, type PlanInput } from "@/lib/plans";
import { activatePlan, getActivePlan, listAllWorkouts, updatePlan } from "@/lib/tracker-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/plan")({
  head: () => ({
    meta: [
      { title: "Plan — Spotter" },
      { name: "description", content: "Pick a workout plan, see what's next and start today's session." },
      { property: "og:title", content: "Plan — Spotter" },
      { property: "og:description", content: "Pick a workout plan, see what's next and start today's session." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PlanPage,
});

function ExerciseList({ exercises }: { exercises: PlanExercise[] }) {
  return (
    <ul className="space-y-1.5">
      {exercises.map((e, i) => (
        <li key={`${e.name}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-background/50 px-3 py-1.5 text-sm">
          <span className="truncate font-semibold">{e.name}</span>
          <span className="shrink-0 font-semibold tabular-nums text-muted-foreground">
            {e.sets} x {e.reps}
          </span>
        </li>
      ))}
    </ul>
  );
}

function PlanPage() {
  const qc = useQueryClient();
  const { status, storageMode, user } = useTrackerSession();
  const ready = status === "ready" && storageMode !== null;
  const mode = storageMode ?? "local";
  const scope = user?.id ?? "device";
  const planKey = ["user_plans", "active", mode, scope] as const;
  const [choosing, setChoosing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<PlanInput | null>(null);

  const plan = useQuery({ queryKey: planKey, enabled: ready, queryFn: () => getActivePlan(mode) });
  const workouts = useQuery({ queryKey: ["workouts", "all", mode, scope] as const, enabled: ready, queryFn: () => listAllWorkouts(mode) });

  const activate = useMutation({
    mutationFn: (input: PlanInput) => activatePlan(mode, input),
    onSuccess: () => {
      clearActiveWorkoutSession(user?.id);
      setChoosing(false);
      setCreating(false);
      setDraft(null);
      toast.success("Plan saved 💪");
      void qc.invalidateQueries({ queryKey: ["user_plans"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const save = useMutation({
    mutationFn: (input: { id: string; plan: PlanInput }) => updatePlan(mode, input.id, input.plan),
    onSuccess: () => {
      clearActiveWorkoutSession(user?.id);
      setDraft(null);
      toast.success("Plan updated");
      void qc.invalidateQueries({ queryKey: ["user_plans"] });
    },
    onError: (error) => toast.error(error.message),
  });

  if (!ready || plan.isLoading) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Plan</h1>
        <CenteredSpinner />
      </div>
    );
  }

  const active = plan.data ?? null;

  if (draft) {
    const setDay = (index: number, day: PlanDay) =>
      setDraft({ ...draft, days: draft.days.map((d, i) => (i === index ? day : d)) });

    const moveDay = (index: number, dir: -1 | 1) => {
      const target = index + dir;
      if (target < 0 || target >= draft.days.length) return;
      const nextDays = [...draft.days];
      const a = nextDays[index];
      const b = nextDays[target];
      if (!a || !b) return;
      nextDays[index] = b;
      nextDays[target] = a;
      setDraft({ ...draft, days: nextDays });
    };

    const removeDay = (index: number) => {
      if (draft.days.length <= 1) {
        toast.error("A plan needs at least one day");
        return;
      }
      setDraft({ ...draft, days: draft.days.filter((_, i) => i !== index) });
    };

    const addDay = () => {
      setDraft({
        ...draft,
        days: [...draft.days, { name: `Day ${draft.days.length + 1}`, exercises: [] }],
      });
    };

    const moveExercise = (dayIdx: number, exIdx: number, dir: -1 | 1) => {
      const day = draft.days[dayIdx];
      if (!day) return;
      const target = exIdx + dir;
      if (target < 0 || target >= day.exercises.length) return;
      const nextExercises = [...day.exercises];
      const a = nextExercises[exIdx];
      const b = nextExercises[target];
      if (!a || !b) return;
      nextExercises[exIdx] = b;
      nextExercises[target] = a;
      setDay(dayIdx, { ...day, exercises: nextExercises });
    };

    const onSave = () => {
      const name = draft.name.trim();
      if (!name || name.length > 80) {
        toast.error("Give your plan a name (up to 80 characters)");
        return;
      }
      const cleanedDays = draft.days.map((d, idx) => ({
        name: d.name.trim() || `Day ${idx + 1}`,
        exercises: d.exercises,
      }));
      if (creating || !active) {
        activate.mutate({ name, days: cleanedDays });
      } else {
        save.mutate({ id: active.id, plan: { name, days: cleanedDays } });
      }
    };

    const isSaving = creating ? activate.isPending : save.isPending;

    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">{creating ? "Create your own plan" : "Edit plan"}</h1>
        <section className="space-y-2 rounded-3xl bg-card p-5">
          <Label htmlFor="plan-name">Plan name</Label>
          <Input
            id="plan-name"
            placeholder="e.g. Push Pull Legs"
            value={draft.name}
            maxLength={80}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            className="h-12 rounded-xl"
          />
        </section>
        {draft.days.map((day, index) => (
          <section key={index} className="space-y-3 rounded-3xl bg-card p-5">
            <div className="flex items-center gap-2">
              <Input
                aria-label={`Day ${index + 1} name`}
                value={day.name}
                maxLength={50}
                onChange={(e) => setDay(index, { ...day, name: e.target.value })}
                className="h-11 flex-1 rounded-xl font-bold"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Move ${day.name} up`}
                disabled={index === 0}
                onClick={() => moveDay(index, -1)}
                className="size-11 shrink-0 text-muted-foreground"
              >
                <ArrowUp className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Move ${day.name} down`}
                disabled={index === draft.days.length - 1}
                onClick={() => moveDay(index, 1)}
                className="size-11 shrink-0 text-muted-foreground"
              >
                <ArrowDown className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Delete ${day.name}`}
                onClick={() => removeDay(index)}
                className="size-11 shrink-0 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
            <ul className="space-y-1.5">
              {day.exercises.map((e, i) => (
                <li key={`${e.name}-${i}`} className="flex items-center gap-1.5 rounded-xl bg-background/50 py-1.5 pl-3 pr-1 text-sm">
                  <span className="min-w-0 flex-1 truncate font-semibold">{e.name}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-muted-foreground">
                    {e.sets} x {e.reps}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Move ${e.name} up`}
                    disabled={i === 0}
                    onClick={() => moveExercise(index, i, -1)}
                    className="size-9 shrink-0 text-muted-foreground"
                  >
                    <ArrowUp className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Move ${e.name} down`}
                    disabled={i === day.exercises.length - 1}
                    onClick={() => moveExercise(index, i, 1)}
                    className="size-9 shrink-0 text-muted-foreground"
                  >
                    <ArrowDown className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${e.name} from ${day.name}`}
                    onClick={() => setDay(index, { ...day, exercises: day.exercises.filter((_, j) => j !== i) })}
                    className="size-9 shrink-0 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
            <AddExercise dayName={day.name} onAdd={(exercise) => setDay(index, { ...day, exercises: [...day.exercises, exercise] })} />
          </section>
        ))}
        <Button type="button" variant="outline" onClick={addDay} className="min-h-[44px] w-full rounded-xl font-semibold">
          <Plus className="size-4" /> Add day
        </Button>
        <div className="sticky bottom-20 z-10 grid grid-cols-2 gap-3">
          <Button onClick={onSave} disabled={isSaving} className="h-12 rounded-xl text-base font-bold shadow-glow">
            {isSaving ? <Spinner className="size-5 text-primary-foreground" /> : "Save plan"}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setDraft(null);
              setCreating(false);
            }}
            disabled={isSaving}
            className="h-12 rounded-xl text-base font-bold"
          >
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  if (!active || choosing) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
          {active ? (
            <Button variant="ghost" size="icon" aria-label="Back to my plan" onClick={() => setChoosing(false)}>
              <ChevronLeft className="size-6" />
            </Button>
          ) : (
            <span />
          )}
          <div className="min-w-0">
            <h1 className="text-3xl font-bold">Plan</h1>
            <p className="text-muted-foreground">Pick a starter plan or build your own.</p>
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setCreating(true);
            setDraft({ name: "", days: [{ name: "Day 1", exercises: [] }] });
          }}
          className="h-12 w-full rounded-xl text-base font-bold"
        >
          <Plus className="size-5" /> Create your own plan
        </Button>
        {STARTER_PLANS.map((starter) => (
          <section key={starter.name} className="space-y-4 rounded-3xl bg-card p-5">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <h2 className="truncate text-xl font-bold">{starter.name}</h2>
              <span className="shrink-0 rounded-full bg-accent px-3 py-1 text-xs font-bold text-accent-foreground">
                {starter.days.length} days
              </span>
            </div>
            {starter.days.map((day) => (
              <div key={day.name} className="space-y-1.5">
                <h3 className="text-sm font-bold uppercase tracking-wide text-primary">{day.name}</h3>
                <ExerciseList exercises={day.exercises} />
              </div>
            ))}
            <Button
              onClick={() => activate.mutate(starter)}
              disabled={activate.isPending}
              aria-label={`Use this plan: ${starter.name}`}
              className="h-12 w-full rounded-xl text-base font-bold shadow-glow"
            >
              {activate.isPending && activate.variables?.name === starter.name ? <Spinner className="size-5 text-primary-foreground" /> : "Use this plan"}
            </Button>
          </section>
        ))}
      </div>
    );
  }

  const next = Math.min(nextDayIndex(active.days, workouts.data ?? []), Math.max(0, active.days.length - 1));
  const ordered = active.days.map((day, index) => ({ day, index }));
  const fromNext = [...ordered.slice(next), ...ordered.slice(0, next)];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">My plan</p>
          <h1 className="truncate text-3xl font-bold">{active.name}</h1>
        </div>
        <Button variant="secondary" onClick={() => setDraft({ name: active.name, days: active.days })} className="h-11 shrink-0 rounded-xl">
          <Pencil className="size-4" /> Edit
        </Button>
      </div>

      <ul className="space-y-3">
        {fromNext.map(({ day, index }) => {
          const isNext = index === next;
          return (
            <li key={`${day.name}-${index}`} className={cn("space-y-3 rounded-3xl border bg-card p-5", isNext ? "border-primary shadow-glow" : "border-transparent")}>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <h2 className="truncate text-xl font-bold">{day.name}</h2>
                {isNext ? (
                  <span className="shrink-0 rounded-full bg-primary px-3 py-1 text-xs font-bold uppercase tracking-wide text-primary-foreground">Up next</span>
                ) : (
                  <span className="shrink-0 text-xs font-semibold text-muted-foreground">Day {index + 1}</span>
                )}
              </div>
              <ExerciseList exercises={day.exercises} />
              {day.exercises.length > 0 && (
                <Button asChild variant={isNext ? "default" : "secondary"} className="h-12 w-full rounded-xl text-base font-bold">
                  <Link to="/log" search={{ planDay: index }}>
                    <Play className="size-5" /> Start this workout
                  </Link>
                </Button>
              )}
            </li>
          );
        })}
      </ul>

      <Button variant="outline" onClick={() => setChoosing(true)} className="h-11 w-full rounded-xl">
        Switch to another plan
      </Button>
    </div>
  );
}

function AddExercise({ dayName, onAdd }: { dayName: string; onAdd: (exercise: PlanExercise) => void }) {
  const [muscle, setMuscle] = useState<MuscleGroup | "Custom">("Chest");
  const [name, setName] = useState<string>(EXERCISES_BY_MUSCLE.Chest[0] ?? "");
  const [sets, setSets] = useState("3");
  const [reps, setReps] = useState("10");

  function handleMuscleChange(next: MuscleGroup | "Custom") {
    setMuscle(next);
    if (next === "Custom") {
      setName("");
    } else {
      setName(EXERCISES_BY_MUSCLE[next][0] ?? "");
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    const setCount = Number(sets);
    const repCount = Number(reps);
    if (!trimmed || trimmed.length > 60) {
      toast.error("Add an exercise name");
      return;
    }
    if (setCount < 1 || setCount > 20 || repCount < 1 || repCount > 100) {
      toast.error("Sets go from 1 to 20 and reps from 1 to 100");
      return;
    }
    onAdd({ name: trimmed, sets: setCount, reps: repCount });
    if (muscle === "Custom") setName("");
  }

  return (
    <form onSubmit={submit} className="space-y-2 border-t border-border/60 pt-3">
      <div className="flex flex-wrap gap-1.5 pb-1">
        {([...MUSCLE_GROUPS, "Custom"] as const).map((group) => (
          <button
            key={group}
            type="button"
            onClick={() => handleMuscleChange(group)}
            className={
              muscle === group
                ? "min-h-[36px] shrink-0 rounded-lg bg-primary px-2.5 text-xs font-bold text-primary-foreground"
                : "min-h-[36px] shrink-0 rounded-lg border border-border/80 bg-background/60 px-2.5 text-xs font-semibold text-muted-foreground"
            }
          >
            {group}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_3.25rem_3.25rem_auto] items-center gap-2">
        {muscle === "Custom" ? (
          <Input
            aria-label={`New exercise for ${dayName}`}
            placeholder="Custom exercise"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            className="h-11 rounded-xl"
          />
        ) : (
          <select
            aria-label={`Select exercise for ${dayName}`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-medium text-foreground"
          >
            {EXERCISES_BY_MUSCLE[muscle].map((exName) => (
              <option key={exName} value={exName}>
                {exName}
              </option>
            ))}
          </select>
        )}
        <Input
          aria-label={`Sets for new exercise on ${dayName}`}
          type="text"
          inputMode="numeric"
          value={sets}
          onChange={(event) => setSets(sanitizeWholeNumber(event.target.value))}
          className="h-11 rounded-xl px-1 text-center"
        />
        <Input
          aria-label={`Reps for new exercise on ${dayName}`}
          type="text"
          inputMode="numeric"
          value={reps}
          onChange={(event) => setReps(sanitizeWholeNumber(event.target.value))}
          className="h-11 rounded-xl px-1 text-center"
        />
        <Button type="submit" size="icon" variant="secondary" aria-label={`Add exercise to ${dayName}`} className="size-11 shrink-0 rounded-xl">
          <Plus className="size-5" />
        </Button>
      </div>
    </form>
  );
}
