import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Drumstick, Plus, Target, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { LinkTextsButton } from "@/components/link-texts-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { CenteredSpinner, Spinner } from "@/components/spinner";
import { EmptyState } from "@/components/empty-state";
import { goalPercent } from "@/lib/day";
import { sanitizeDecimal } from "@/lib/number-input";
import { useTrackerSession } from "@/components/tracker-session";
import {
  addMeal,
  DEFAULT_PROTEIN_GOAL,
  deleteMeal,
  type Meal,
  getProteinGoal,
  listTodayMeals,
  saveProteinGoal,
} from "@/lib/tracker-store";

export const Route = createFileRoute("/_app/diet")({
  head: () => ({
    meta: [
      { title: "Diet — Spotter" },
      { name: "description", content: "Track today's protein against your daily goal." },
      { property: "og:title", content: "Diet — Spotter" },
      { property: "og:description", content: "Track today's protein against your daily goal." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DietPage,
});

const mealSchema = z.object({
  meal_name: z.string().trim().min(1, "Add a meal name").max(80, "Keep the meal name under 80 characters"),
  protein_grams: z.coerce.number().min(0, "Protein can't be negative").max(500, "Protein maxes out at 500g per meal").transform((n) => Math.round(n)),
  calories: z.coerce.number().min(0, "Calories can't be negative").max(10000, "Calories max out at 10,000 per meal").transform((n) => Math.round(n)),
});
const goalSchema = z.coerce.number().min(1, "Goal must be at least 1g").max(1000, "That's a lot of protein").transform((n) => Math.round(n));

function DietPage() {
  const qc = useQueryClient();
  const { status, storageMode, user } = useTrackerSession();
  const ready = status === "ready" && storageMode !== null;
  const mode = storageMode ?? "local";
  const scope = user?.id ?? "device";
  const mealsKey = ["meals", "today", mode, scope] as const;
  const settingsKey = ["user_settings", mode, scope] as const;
  const [meal, setMeal] = useState({ meal_name: "", protein_grams: "", calories: "" });
  const [goalInput, setGoalInput] = useState("");

  const settings = useQuery({
    queryKey: settingsKey,
    enabled: ready,
    queryFn: () => getProteinGoal(mode),
  });

  const meals = useQuery({
    queryKey: mealsKey,
    enabled: ready,
    queryFn: () => listTodayMeals(mode),
  });

  useEffect(() => {
    if (settings.data !== undefined) setGoalInput(String(settings.data));
  }, [settings.data]);

  const saveGoal = useMutation({
    mutationFn: (goal: number) => saveProteinGoal(mode, user?.id, goal),
    onSuccess: () => {
      toast.success("Goal updated 🎯");
      void qc.invalidateQueries({ queryKey: settingsKey });
    },
    onError: (error) => toast.error(error.message),
  });

  const addMealMutation = useMutation({
    mutationFn: (input: z.infer<typeof mealSchema>) => addMeal(mode, input),
    onSuccess: () => {
      setMeal({ meal_name: "", protein_grams: "", calories: "" });
      toast.success("Meal added 🍗");
      void qc.invalidateQueries({ queryKey: mealsKey });
    },
    onError: (error) => toast.error(error.message),
  });

  const removeMeal = useMutation({
    mutationFn: (id: string) => deleteMeal(mode, id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["meals"] });
      const prev = qc.getQueriesData<Meal[]>({ queryKey: ["meals"] });
      const deleted = meals.data?.find((m) => m.id === id);
      qc.setQueriesData<Meal[]>({ queryKey: ["meals"] }, (old) =>
        old ? old.filter((m) => m.id !== id) : old,
      );
      return { prev, deleted };
    },
    onSuccess: (_data, _id, ctx) => {
      const deleted = ctx?.deleted;
      if (deleted) {
        toast.success("Meal deleted", {
          duration: 6000,
          action: {
            label: "Undo",
            onClick: () => {
              void addMeal(
                mode,
                {
                  meal_name: deleted.meal_name,
                  protein_grams: deleted.protein_grams,
                  calories: deleted.calories,
                  created_at: deleted.created_at,
                },
                deleted.created_at,
              ).then(() => qc.invalidateQueries({ queryKey: ["meals"] }));
            },
          },
        });
      }
      void qc.invalidateQueries({ queryKey: ["meals"] });
    },
    onError: (error, _id, ctx) => {
      if (ctx?.prev) {
        for (const [key, data] of ctx.prev) qc.setQueryData(key, data);
      }
      toast.error(error.message);
    },
  });

  function onSaveGoal(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    const parsed = goalSchema.safeParse(goalInput);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Enter a valid goal");
      return;
    }
    saveGoal.mutate(parsed.data);
  }

  function onAddMeal(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    const parsed = mealSchema.safeParse(meal);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check your entry");
      return;
    }
    addMealMutation.mutate(parsed.data);
  }

  const goal = settings.data ?? DEFAULT_PROTEIN_GOAL;
  const total = (meals.data ?? []).reduce((sum, item) => sum + item.protein_grams, 0);
  const totalCalories = (meals.data ?? []).reduce((sum, item) => sum + (item.calories ?? 0), 0);
  const pct = goalPercent(total, goal);
  const left = Math.max(0, goal - total);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Protein</h1>
          <p className="text-muted-foreground">Fuel the gains.</p>
        </div>
        <LinkTextsButton mode={mode} ready={ready} />
      </div>

      <section className="space-y-4 rounded-3xl bg-card p-5">
        {!ready || settings.isLoading || meals.isLoading ? (
          <CenteredSpinner />
        ) : (
          <>
            <div className="flex items-end justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Today</p>
                <p className="font-display text-4xl font-bold">
                  <span className="text-primary">{total}</span>
                  <span className="text-xl text-muted-foreground"> / {goal}g</span>
                </p>
              </div>
              <p className="text-sm font-semibold text-muted-foreground">
                {left === 0 ? "Goal smashed! 🔥" : `${left}g to go`}
              </p>
            </div>
            <p className="text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">{totalCalories}</span> kcal today
            </p>
            <Progress value={pct} aria-label="Protein progress" className="h-4 bg-muted" />
          </>
        )}
        <form onSubmit={onSaveGoal} className="flex items-end gap-2">
          <div className="flex-1 space-y-2">
            <Label htmlFor="goal" className="flex items-center gap-1">
              <Target className="size-4 text-primary" /> Daily goal (g)
            </Label>
            <Input id="goal" type="text" inputMode="decimal" value={goalInput} onChange={(event) => setGoalInput(sanitizeDecimal(event.target.value))} className="h-11 rounded-xl" />
          </div>
          <Button type="submit" variant="secondary" disabled={!ready || saveGoal.isPending} className="h-11 rounded-xl">
            {saveGoal.isPending ? <Spinner className="size-4" /> : "Save goal"}
          </Button>
        </form>
      </section>

      <form onSubmit={onAddMeal} className="space-y-4 rounded-3xl bg-card p-5">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <div className="space-y-2">
            <Label htmlFor="meal">Meal</Label>
            <Input id="meal" placeholder="Chicken bowl" value={meal.meal_name} onChange={(event) => setMeal({ ...meal, meal_name: event.target.value })} className="h-12 rounded-xl" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="protein">Protein (g)</Label>
            <Input id="protein" type="text" inputMode="decimal" placeholder="40" value={meal.protein_grams} onChange={(event) => setMeal({ ...meal, protein_grams: sanitizeDecimal(event.target.value) })} className="h-12 rounded-xl" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="calories">kcal</Label>
            <Input id="calories" type="text" inputMode="decimal" placeholder="500" value={meal.calories} onChange={(event) => setMeal({ ...meal, calories: sanitizeDecimal(event.target.value) })} className="h-12 rounded-xl" />
          </div>
        </div>
        <Button type="submit" disabled={!ready || addMealMutation.isPending} className="h-12 w-full rounded-xl text-base font-bold shadow-glow">
          {addMealMutation.isPending ? <Spinner className="size-5 text-primary-foreground" /> : <><Plus className="size-5" /> Add meal</>}
        </Button>
      </form>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Today's meals</h2>
        {!ready || meals.isLoading ? (
          <CenteredSpinner />
        ) : !meals.data || meals.data.length === 0 ? (
          <EmptyState icon={<Drumstick className="size-8" />} title="No meals logged yet" hint="Add what you ate to start filling your protein bar." />
        ) : (
          <ul className="space-y-2">
            {meals.data.map((item) => (
              <li key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-3 rounded-2xl bg-card p-4">
                <p className="truncate font-semibold">{item.meal_name}</p>
                <span className="shrink-0 rounded-full bg-accent px-3 py-1 text-sm font-bold text-accent-foreground">{item.protein_grams}g</span>
                <span className="shrink-0 rounded-full bg-muted px-3 py-1 text-sm font-semibold text-muted-foreground">{item.calories ?? 0} kcal</span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${item.meal_name}`}
                  disabled={removeMeal.isPending && removeMeal.variables === item.id}
                  onClick={() => removeMeal.mutate(item.id)}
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
