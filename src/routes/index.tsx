import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, MessageSquare, Send, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { buildSmsStartHref, getLinqPhoneNumber } from "@/lib/sms";
import { getSavedLinkCode, saveLinkCode } from "@/lib/text-sync";

const TITLE = "Spotter — Your gym buddy. Just text.";
const DESCRIPTION =
  "Text your sets and meals to Spotter and it logs your lifts and protein for you. No app to learn.";

const EXAMPLES = [
  { text: "squat 3x8 50kg", note: "Logs 3 sets of squats" },
  { text: "bench 3x10 40kg", note: "Logs 3 sets of bench" },
  { text: "2 eggs and dal", note: "Adds protein to today" },
] as const;

const TESTER_CHIPS = [
  "START",
  "squat 3x8 50kg",
  "2 eggs and dal",
  "TODAY",
  "PROTEIN",
  "LAST squat",
  "WEEK",
  "HELP",
] as const;
const BRAIN_ERROR = "Spotter's brain is warming up, try again in a minute.";

type Turn = { from: "me" | "spotter"; text: string };

const LINK_CODE_IN_REPLY = /\bcode:? ([A-Z2-9]{6})\b/;

async function askBrain(text: string, demoId: string): Promise<string | null> {
  const response = await fetch("/api/brain", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, ...(demoId ? { demoId } : {}) }),
  });
  if (!response.ok) return null;
  const data: unknown = await response.json();
  if (typeof data === "object" && data !== null && "reply" in data && typeof data.reply === "string" && data.reply.trim()) {
    return data.reply;
  }
  return null;
}

// Links this browser's tester profile to the app, so /log pulls in what was sent here.
function rememberLinkCode(reply: string): boolean {
  const match = LINK_CODE_IN_REPLY.exec(reply);
  if (!match?.[1]) return false;
  try {
    saveLinkCode(match[1]);
    return true;
  } catch {
    return false;
  }
}

async function ensureTesterLinked(demoId: string): Promise<void> {
  if (!demoId) return;
  try {
    if (getSavedLinkCode()) return;
    const reply = await askBrain("LINK", demoId);
    if (reply) rememberLinkCode(reply);
  } catch {
    // Linking is best effort; the tester still answers.
  }
}

function WebTester() {
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [sending, setSending] = useState(false);

  // Link this browser as soon as the tester shows, so Open app syncs even if tapped right after a send.
  useEffect(() => {
    try {
      let demoId = localStorage.getItem("spotter_demo_id") ?? "";
      if (!demoId) {
        demoId = crypto.randomUUID();
        localStorage.setItem("spotter_demo_id", demoId);
      }
      void ensureTesterLinked(demoId);
    } catch {
      // ignore storage errors
    }
  }, []);

  async function send(event: FormEvent) {
    event.preventDefault();
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    setText("");
    setTurns((prev) => [...prev, { from: "me", text: message }]);
    let reply = BRAIN_ERROR;
    try {
      let demoId = "";
      try {
        demoId = localStorage.getItem("spotter_demo_id") ?? "";
        if (!demoId) {
          demoId = crypto.randomUUID();
          localStorage.setItem("spotter_demo_id", demoId);
        }
      } catch {
        // ignore storage errors
      }
      const answer = await askBrain(message, demoId);
      if (answer) {
        reply = answer;
        if (!rememberLinkCode(answer)) void ensureTesterLinked(demoId);
      }
    } catch {
      // Network or parsing failure: the warming-up message below is shown.
    }
    setTurns((prev) => [...prev, { from: "spotter", text: reply }]);
    setSending(false);
  }

  return (
    <section aria-labelledby="tester-heading" className="mt-8 rounded-3xl border border-border/80 bg-card/70 p-4 text-left">
      <h2 id="tester-heading" className="text-sm font-bold text-foreground">
        No US number? Try Spotter here
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        What you log here shows up when you tap Open app on this browser.
      </p>
      {turns.length > 0 && (
        <ul aria-live="polite" className="mt-3 space-y-2">
          {turns.map((turn, index) => (
            <li key={index} className={turn.from === "me" ? "flex justify-end" : "flex justify-start"}>
              <p
                className={
                  turn.from === "me"
                    ? "max-w-[85%] whitespace-pre-wrap break-words rounded-3xl rounded-br-md border border-primary/30 bg-primary/10 px-4 py-2 text-sm font-semibold text-foreground"
                    : "max-w-[85%] whitespace-pre-wrap break-words rounded-3xl rounded-bl-md bg-muted px-4 py-2 text-sm text-foreground"
                }
              >
                {turn.text}
              </p>
            </li>
          ))}
          {sending && (
            <li className="flex justify-start">
              <p className="rounded-3xl rounded-bl-md bg-muted px-4 py-2 text-sm text-muted-foreground">Spotter is typing…</p>
            </li>
          )}
        </ul>
      )}
      <form onSubmit={send} className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <Input
          aria-label="Message to Spotter"
          placeholder="squat 3x8 50kg"
          value={text}
          maxLength={300}
          onChange={(event) => setText(event.target.value)}
          className="h-11 rounded-xl"
        />
        <Button type="submit" disabled={sending || !text.trim()} className="h-11 shrink-0 rounded-xl font-bold">
          <Send className="size-4" /> Send
        </Button>
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {TESTER_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => setText(chip)}
            className="rounded-full border border-border bg-background/60 px-3 py-1.5 font-mono text-xs font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
          >
            {chip}
          </button>
        ))}
      </div>
    </section>
  );
}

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

            <WebTester />

            <div className="mt-8 grid gap-3 text-left">
              <div className="rounded-2xl border border-border/80 bg-card p-4">
                <h2 className="font-display text-base font-bold text-foreground">Text your sets</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Send a quick text like &ldquo;Bench 60kg 3x8&rdquo; and Spotter logs it.
                </p>
              </div>
              <div className="rounded-2xl border border-border/80 bg-card p-4">
                <h2 className="font-display text-base font-bold text-foreground">Track protein</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Log meals in seconds and hit your daily protein target.
                </p>
              </div>
              <div className="rounded-2xl border border-border/80 bg-card p-4">
                <h2 className="font-display text-base font-bold text-foreground">Follow a plan</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Pick a starter split or build your own custom workout plan.
                </p>
              </div>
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
