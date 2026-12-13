import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { Dumbbell, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CenteredSpinner, Spinner } from "@/components/spinner";
import { EmptyState } from "@/components/empty-state";
import { startOfTodayISO } from "@/lib/day";

export const Route = createFileRoute("/_authenticated/log")({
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

const KEY = ["workouts", "today"];

function LogPage() {
  const qc = useQueryClient();
  const [form, setForm] = useState({ exercise_name: "", sets: "", reps: "", weight_kg: "" });

  const { data, isLoading } = useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("workouts")
        .select("id, exercise_name, sets, reps, weight_kg, created_at")
        .gte("created_at", startOfTodayISO())
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const add = useMutation({
    mutationFn: async (w: z.infer<typeof workoutSchema>) => {
      const { error } = await supabase.from("workouts").insert(w);
      if (error) throw error;
    },
    onSuccess: () => {
      setForm({ exercise_name: "", sets: "", reps: "", weight_kg: "" });
      toast.success("Set logged 💪");
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("workouts").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
    onError: (e) => toast.error(e.message),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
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
            onChange={(e) => setForm({ ...form, exercise_name: e.target.value })}
            className="h-12 rounded-xl"
          />
        </div>
        <div className="grid grid-cols-3 gap-3">
          {([
            ["sets", "Sets", "3"],
            ["reps", "Reps", "10"],
            ["weight_kg", "Weight (kg)", "60"],
          ] as const).map(([k, label, ph]) => (
            <div key={k} className="space-y-2">
              <Label htmlFor={k}>{label}</Label>
              <Input
                id={k}
                type="number"
                inputMode="decimal"
                step={k === "weight_kg" ? "0.5" : "1"}
                placeholder={ph}
                value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                className="h-12 rounded-xl"
              />
            </div>
          ))}
        </div>
        <Button type="submit" disabled={add.isPending} className="h-12 w-full rounded-xl text-base font-bold shadow-glow">
          {add.isPending ? <Spinner className="size-5 text-primary-foreground" /> : <><Plus className="size-5" /> Add workout</>}
        </Button>
      </form>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Today</h2>
        {isLoading ? (
          <CenteredSpinner />
        ) : !data || data.length === 0 ? (
          <EmptyState icon={<Dumbbell className="size-8" />} title="No lifts yet today" hint="Log your first set above and it'll show up here." />
        ) : (
          <ul className="space-y-2">
            {data.map((w) => (
              <li key={w.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-card p-4">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{w.exercise_name}</p>
                  <p className="text-sm text-muted-foreground">
                    {w.sets} × {w.reps} @ <span className="font-semibold text-primary">{Number(w.weight_kg)} kg</span>
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${w.exercise_name}`}
                  disabled={remove.isPending && remove.variables === w.id}
                  onClick={() => remove.mutate(w.id)}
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
