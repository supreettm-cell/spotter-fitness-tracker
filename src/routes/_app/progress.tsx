import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { LineChart as LineIcon } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CenteredSpinner } from "@/components/spinner";
import { EmptyState } from "@/components/empty-state";
import { useTrackerSession } from "@/components/tracker-session";
import { getProteinGoal, listAllWorkouts, listMealsSince } from "@/lib/tracker-store";
import { addDays, lastNDaysTotals, startOfDay, topWeightByDay } from "@/lib/workout-log";

export const Route = createFileRoute("/_app/progress")({
  head: () => ({
    meta: [
      { title: "Progress — Spotter" },
      { name: "description", content: "Charts of your lifts, protein and calories." },
      { property: "og:title", content: "Progress — Spotter" },
      { property: "og:description", content: "Charts of your lifts, protein and calories." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

const axis = { stroke: "var(--muted-foreground)", fontSize: 12, tickLine: false, axisLine: false } as const;
const tooltip = { contentStyle: { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12 }, labelStyle: { color: "var(--foreground)" } };
const short = (k: string) => new Date(`${k}T00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function Page() {
  const { status, storageMode, user } = useTrackerSession();
  const ready = status === "ready" && storageMode !== null;
  const mode = storageMode ?? "local";
  const scope = user?.id ?? "device";
  const since = addDays(startOfDay(new Date()), -6).toISOString();
  const workouts = useQuery({ queryKey: ["workouts", "all", mode, scope], enabled: ready, queryFn: () => listAllWorkouts(mode) });
  const meals = useQuery({ queryKey: ["meals", "week", mode, scope, since], enabled: ready, queryFn: () => listMealsSince(mode, since) });
  const goal = useQuery({ queryKey: ["user_settings", mode, scope], enabled: ready, queryFn: () => getProteinGoal(mode) });
  const exercises = [...new Set((workouts.data ?? []).map((w) => w.exercise_name))].sort();
  const [picked, setPicked] = useState<string>();
  const exercise = picked && exercises.includes(picked) ? picked : exercises[0];
  const liftData = exercise ? topWeightByDay(workouts.data ?? [], exercise).map((d) => ({ ...d, label: short(d.day) })) : [];
  const week = lastNDaysTotals(meals.data ?? [], 7).map((d) => ({ ...d, label: short(d.day) }));

  if (!ready || workouts.isLoading || meals.isLoading || goal.isLoading) return <CenteredSpinner />;

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Progress</h1>
      <section className="space-y-4 rounded-3xl bg-card p-5">
        <h2 className="text-lg font-bold">Top weight per day</h2>
        {exercises.length === 0 ? (
          <EmptyState icon={<LineIcon className="size-8" />} title="No lifts yet" hint="Log some sets and your progress line shows up here." />
        ) : (
          <>
            <Select value={exercise ?? ""} onValueChange={setPicked}>
              <SelectTrigger aria-label="Exercise" className="h-11 rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                {exercises.map((e) => <SelectItem key={e} value={e}>{e}</SelectItem>)}
              </SelectContent>
            </Select>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={liftData} margin={{ left: -16, right: 8, top: 8 }}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" {...axis} />
                  <YAxis {...axis} unit=" kg" width={80} />
                  <Tooltip {...tooltip} formatter={(v) => [`${v} kg`, "Top weight"]} />
                  <Line isAnimationActive={false} type="monotone" dataKey="weight" stroke="#84CC16" strokeWidth={3} dot={{ r: 4, fill: "#84CC16" }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </section>

      <WeekChart title="Protein — last 7 days" data={week} dataKey="protein" unit="g" goal={goal.data} />
      <WeekChart title="Calories — last 7 days" data={week} dataKey="calories" unit="kcal" />
    </div>
  );
}

function WeekChart({ title, data, dataKey, unit, goal }: { title: string; data: object[]; dataKey: string; unit: string; goal?: number | undefined }) {
  const hasData = data.some((d) => Number((d as Record<string, unknown>)[dataKey] ?? 0) > 0);
  const minMax = goal ?? (unit === "kcal" ? 500 : undefined);
  return (
    <section className="space-y-4 rounded-3xl bg-card p-5">
      <h2 className="text-lg font-bold">{title}</h2>
      {!hasData ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          No {dataKey} logged in the last 7 days.
        </p>
      ) : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ left: -16, right: 8, top: 16 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" {...axis} />
              <YAxis
                {...axis}
                width={80}
                tickFormatter={(v) => `${v} ${unit}`}
                {...(minMax ? { domain: [0, (max: number) => Math.max(max, minMax)] as [number, (max: number) => number] } : {})}
              />
              <Tooltip {...tooltip} cursor={{ fill: "var(--muted)" }} formatter={(v) => [`${v} ${unit}`, title.split(" ")[0]]} />
              <Bar isAnimationActive={false} dataKey={dataKey} fill="#84CC16" radius={[8, 8, 0, 0]} />
              {goal ? <ReferenceLine y={goal} stroke="var(--foreground)" strokeDasharray="6 4" label={{ value: `Goal ${goal}g`, fill: "var(--foreground)", fontSize: 12, position: "insideTopRight" }} /> : null}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
