import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, MessageSquare, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildSmsStartHref, getLinqPhoneNumber } from "@/lib/sms";

const TITLE = "Spotter — Your gym buddy. Just text.";
const DESCRIPTION =
  "Text your sets and meals to Spotter and it logs your lifts and protein for you. No app to learn.";

const EXAMPLES = [
  { text: "squat 3x8 50kg", note: "Logs 3 sets of squats" },
  { text: "bench 3x10 40kg", note: "Logs 3 sets of bench" },
  { text: "2 eggs and dal", note: "Adds protein to today" },
] as const;

export const Route = createFileRoute("/")({
  loader: async () => {
    try {
      const linqPhoneNumber = await getLinqPhoneNumber();
      return { linqPhoneNumber };
    } catch {
      return { linqPhoneNumber: null };
    }
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LandingPage,
});

function LandingPage() {
  const loaderData = Route.useLoaderData();
  const configuredPhone =
    loaderData?.linqPhoneNumber ?? import.meta.env["VITE_LINQ_PHONE_NUMBER"] ?? null;
  const smsHref = buildSmsStartHref(configuredPhone);

  return (
    <div className="relative min-h-screen overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[-12rem] size-[32rem] -translate-x-1/2 rounded-full bg-primary/15 blur-3xl"
      />

      <div className="relative mx-auto flex min-h-screen w-full max-w-md flex-col px-5 pb-10 sm:max-w-lg">
        <header className="flex h-16 items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Zap className="size-4" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-foreground">
              Spotter
            </span>
          </div>
          <Link
            to="/log"
            className="text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            Open app
          </Link>
        </header>

        <main className="flex flex-1 flex-col">
          <section className="pt-8 text-center sm:pt-14">
            <p className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card/70 px-3 py-1 text-xs font-semibold text-muted-foreground">
              <MessageSquare className="size-3.5 text-primary" />
              No app to learn. Works over SMS.
            </p>
            <h1 className="mt-5 font-display text-5xl font-bold leading-[1.02] tracking-tight text-foreground sm:text-6xl">
              Your gym buddy.
              <br />
              <span className="text-primary">Just text.</span>
            </h1>
            <p className="mx-auto mt-4 max-w-xs text-base leading-relaxed text-muted-foreground">
              Text what you lifted and what you ate. Spotter logs your sets and protein for you.
            </p>

            <div className="mt-8 flex flex-col items-center gap-3">
              {smsHref ? (
                <Button
                  asChild
                  size="lg"
                  className="h-16 w-full rounded-2xl font-display text-xl font-bold shadow-glow"
                >
                  <a href={smsHref}>
                    <MessageSquare className="size-6" />
                    Text START
                  </a>
                </Button>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  disabled
                  className="h-16 w-full rounded-2xl font-display text-xl font-bold"
                >
                  <MessageSquare className="size-6" />
                  Text START
                </Button>
              )}
              <p className="text-xs text-muted-foreground">
                {smsHref
                  ? "Opens your messages with START ready. You press send."
                  : "Texting coming soon"}
              </p>
              <Button
                asChild
                variant="outline"
                size="lg"
                className="mt-1 h-12 w-full rounded-2xl text-base font-semibold"
              >
                <Link to="/log">
                  Open app
                  <ArrowRight className="size-4" />
                </Link>
              </Button>
            </div>
          </section>

          <section aria-labelledby="examples-heading" className="mt-12">
            <h2
              id="examples-heading"
              className="text-center text-xs font-bold uppercase tracking-[0.18em] text-muted-foreground"
            >
              Then text things like
            </h2>
            <ul className="mt-4 space-y-3">
              {EXAMPLES.map(({ text, note }) => (
                <li key={text} className="flex flex-col items-end gap-1">
                  <code className="rounded-3xl rounded-br-md border border-primary/30 bg-primary/10 px-4 py-2.5 font-mono text-base font-semibold text-foreground">
                    {text}
                  </code>
                  <span className="pr-1 text-xs text-muted-foreground">{note}</span>
                </li>
              ))}
            </ul>
          </section>
        </main>
      </div>
    </div>
  );
}
