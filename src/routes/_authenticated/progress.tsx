import { createFileRoute } from "@tanstack/react-router";
import { LineChart } from "lucide-react";

export const Route = createFileRoute("/_authenticated/progress")({
  head: () => ({
    meta: [
      { title: "Progress — Spotter" },
      { name: "description", content: "Workout charts are coming soon to Spotter." },
      { property: "og:title", content: "Progress — Spotter" },
      { property: "og:description", content: "Workout charts are coming soon to Spotter." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Progress</h1>
      <div className="flex flex-col items-center gap-4 rounded-3xl bg-card px-6 py-12 text-center">
        <span className="grid size-16 place-items-center rounded-2xl bg-accent text-accent-foreground">
          <LineChart className="size-8" />
        </span>
        <span className="rounded-full bg-primary px-3 py-1 text-xs font-bold uppercase tracking-wide text-primary-foreground">
          Coming soon
        </span>
        <h2 className="text-2xl font-bold">Workout charts</h2>
        <p className="text-muted-foreground">See your lifts climb week over week with charts of your volume and personal bests.</p>
      </div>
    </div>
  );
}
