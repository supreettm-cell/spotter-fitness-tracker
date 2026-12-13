import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Drumstick, Plus, Target, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { CenteredSpinner, Spinner } from "@/components/spinner";
import { EmptyState } from "@/components/empty-state";
import { goalPercent, startOfTodayISO } from "@/lib/day";

export const Route = createFileRoute("/_authenticated/diet")({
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

const DEFAULT_GOAL = 120;
const MEALS_KEY = ["meals", "today"];
const SETTINGS_KEY = ["user_settings"];

const mealSchema = z.object({
  meal_name: z.string().trim().min(1, "Add a meal name").max(80),
  protein_grams: z.coerce.number().int().min(0, "Protein can't be negative").max(500),
});
const goalSchema = z.coerce.number().int().min(1, "Goal must be at least 1g").max(1000, "That's a lot of protein");

function DietPage() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const [meal, setMeal] = useState({ meal_name: "", protein_grams: "" });
  const [goalInput, setGoalInput] = useState("");

  const settings = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase.from("user_settings").select("daily_protein_goal").maybeSingle();
      if (error) throw error;
      return data?.daily_protein_goal ?? DEFAULT_GOAL;
    },
  });

  const meals = useQuery({
    queryKey: MEALS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("meals")
        .select("id, meal_name, protein_grams, created_at")
        .gte("created_at", startOfTodayISO())
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (settings.data !== undefined) setGoalInput(String(settings.data));
  }, [settings.data]);

  const saveGoal = useMutation({
    mutationFn: async (goal: number) => {
      const { error } = await supabase
        .from("user_settings")
        .upsert({ user_id: user.id, daily_protein_goal: goal }, { onConflict: "user_id" });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Goal updated 🎯");
      void qc.invalidateQueries({ queryKey: SETTINGS_KEY });
    },
    onError: (e) => toast.error(e.message),
  });

  const addMeal = useMutation({
    mutationFn: async (m: z.infer<typeof mealSchema>) => {
      const { error } = await supabase.from("meals").insert(m);
      if (error) throw error;
    },
    onSuccess: () => {
      setMeal({ meal_name: "", protein_grams: "" });
      toast.success("Meal added 🍗");
      void qc.invalidateQueries({ queryKey: MEALS_KEY });
    },
    onError: (e) => toast.error(e.message),
  });

  const removeMeal = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("meals").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: MEALS_KEY }),
    onError: (e) => toast.error(e.message),
  });

  function onSaveGoal(e: FormEvent) {
    e.preventDefault();
    const parsed = goalSchema.safeParse(goalInput);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Enter a valid goal");
      return;
    }
    saveGoal.mutate(parsed.data);
  }

  function onAddMeal(e: FormEvent) {
    e.preventDefault();
    const parsed = mealSchema.safeParse(meal);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check your entry");
      return;
    }
    addMeal.mutate(parsed.data);
  }

  const goal = settings.data ?? DEFAULT_GOAL;
  const total = (meals.data ?? []).reduce((sum, m) => sum + m.protein_grams, 0);
  const pct = goalPercent(total, goal);
  const left = Math.max(0, goal - total);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Protein</h1>
        <p className="text-muted-foreground">Fuel the gains.</p>
      </div>

      <section className="space-y-4 rounded-3xl bg-card p-5">
        {settings.isLoading || meals.isLoading ? (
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
            <Progress value={pct} aria-label="Protein progress" className="h-4 bg-muted" />
          </>
        )}
        <form onSubmit={onSaveGoal} className="flex items-end gap-2">
          <div className="flex-1 space-y-2">
            <Label htmlFor="goal" className="flex items-center gap-1">
              <Target className="size-4 text-primary" /> Daily goal (g)
            </Label>
            <Input id="goal" type="number" inputMode="numeric" value={goalInput} onChange={(e) => setGoalInput(e.target.value)} className="h-11 rounded-xl" />
          </div>
          <Button type="submit" variant="secondary" disabled={saveGoal.isPending} className="h-11 rounded-xl">
            {saveGoal.isPending ? <Spinner className="size-4" /> : "Save goal"}
          </Button>
        </form>
      </section>

      <form onSubmit={onAddMeal} className="space-y-4 rounded-3xl bg-card p-5">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3">
          <div className="space-y-2">
            <Label htmlFor="meal">Meal</Label>
            <Input id="meal" placeholder="Chicken bowl" value={meal.meal_name} onChange={(e) => setMeal({ ...meal, meal_name: e.target.value })} className="h-12 rounded-xl" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="protein">Protein (g)</Label>
            <Input id="protein" type="number" inputMode="numeric" placeholder="40" value={meal.protein_grams} onChange={(e) => setMeal({ ...meal, protein_grams: e.target.value })} className="h-12 rounded-xl" />
          </div>
        </div>
        <Button type="submit" disabled={addMeal.isPending} className="h-12 w-full rounded-xl text-base font-bold shadow-glow">
          {addMeal.isPending ? <Spinner className="size-5 text-primary-foreground" /> : <><Plus className="size-5" /> Add meal</>}
        </Button>
      </form>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Today's meals</h2>
        {meals.isLoading ? (
          <CenteredSpinner />
        ) : !meals.data || meals.data.length === 0 ? (
          <EmptyState icon={<Drumstick className="size-8" />} title="No meals logged yet" hint="Add what you ate to start filling your protein bar." />
        ) : (
          <ul className="space-y-2">
            {meals.data.map((m) => (
              <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-2xl bg-card p-4">
                <p className="truncate font-semibold">{m.meal_name}</p>
                <span className="shrink-0 rounded-full bg-accent px-3 py-1 text-sm font-bold text-accent-foreground">{m.protein_grams}g</span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${m.meal_name}`}
                  disabled={removeMeal.isPending && removeMeal.variables === m.id}
                  onClick={() => removeMeal.mutate(m.id)}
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
