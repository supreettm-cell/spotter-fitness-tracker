import { createFileRoute, Link } from "@tanstack/react-router";
import { Dumbbell, Drumstick, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Spotter — Text your sets, hit your protein" },
      { name: "description", content: "Log your lifts and protein in seconds. Built for college students." },
      { property: "og:title", content: "Spotter — Text your sets, hit your protein" },
      { property: "og:description", content: "Log your lifts and protein in seconds. Built for college students." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-between px-6 py-10">
      <div className="flex items-center gap-2 text-lg font-bold">
        <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
          <Zap className="size-5" />
        </span>
        <span className="font-display">Spotter</span>
      </div>

      <section className="space-y-6">
        <h1 className="text-5xl font-bold leading-tight">
          Text your sets,
          <br />
          <span className="text-primary">hit your protein.</span>
        </h1>
        <p className="text-lg text-muted-foreground">
          The fastest way to log lifts and track protein between classes. No fluff, just gains.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-card p-4">
            <Dumbbell className="mb-2 size-6 text-primary" />
            <p className="font-semibold">Log workouts</p>
            <p className="text-sm text-muted-foreground">Sets, reps, kg.</p>
          </div>
          <div className="rounded-2xl bg-card p-4">
            <Drumstick className="mb-2 size-6 text-primary" />
            <p className="font-semibold">Track protein</p>
            <p className="text-sm text-muted-foreground">Hit your daily goal.</p>
          </div>
        </div>
      </section>

      <div className="space-y-3">
        <Button asChild size="lg" className="h-14 w-full rounded-2xl text-base font-bold shadow-glow">
          <Link to="/auth">Get started</Link>
        </Button>
        <Button asChild variant="ghost" className="w-full">
          <Link to="/log">I already have an account</Link>
        </Button>
      </div>
    </main>
  );
}
