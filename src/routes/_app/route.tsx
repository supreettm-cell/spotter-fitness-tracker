import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Drumstick, Dumbbell, LineChart, LogIn, LogOut, MessageSquare, X, Zap } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { TrackerSessionProvider, useTrackerSession } from "@/components/tracker-session";
import { HeaderRestTimer, RestTimerProvider } from "@/components/rest-timer";
import { buildSmsStartHref, SMS_FALLBACK_TEXT } from "@/lib/sms";

const getLinqPhoneNumber = createServerFn({ method: "GET" }).handler(() => {
  const raw = process.env["LINQ_PHONE_NUMBER"] ?? process.env["VITE_LINQ_PHONE_NUMBER"] ?? "";
  return raw.trim() || null;
});

export const Route = createFileRoute("/_app")({
  loader: async () => {
    try {
      const linqPhoneNumber = await getLinqPhoneNumber();
      return { linqPhoneNumber };
    } catch {
      return { linqPhoneNumber: null };
    }
  },
  component: AppWithSession,
});

const tabs = [
  { to: "/log", label: "Log", icon: Dumbbell },
  { to: "/diet", label: "Diet", icon: Drumstick },
  { to: "/progress", label: "Progress", icon: LineChart },
  { to: "/plan", label: "Plan", icon: CalendarCheck },
] as const;

function AppWithSession() {
  return (
    <TrackerSessionProvider>
      <RestTimerProvider>
        <AppLayout />
      </RestTimerProvider>
    </TrackerSessionProvider>
  );
}

function AppLayout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const loaderData = Route.useLoaderData();
  const { storageMode, user } = useTrackerSession();
  const hasEmailAccount = Boolean(user && !user.is_anonymous);
  const configuredPhone =
    loaderData?.linqPhoneNumber ?? import.meta.env["VITE_LINQ_PHONE_NUMBER"] ?? null;
  const smsHref = buildSmsStartHref(configuredPhone);
  const [smsConnected, setSmsConnected] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("spotter_sms_connected") === "1";
  });
  const [smsDismissed, setSmsDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("spotter_sms_dismissed") === "1";
  });

  function markSmsConnected() {
    setSmsConnected(true);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("spotter_sms_connected", "1");
    }
  }

  function dismissSmsPrompt() {
    setSmsDismissed(true);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("spotter_sms_dismissed", "1");
    }
  }

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    const { error } = await supabase.auth.signOut();
    if (error) {
      toast.error(error.message);
      return;
    }
    await navigate({ to: "/log", replace: true });
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border/80 bg-background/95 px-4 backdrop-blur-sm">
        <Link to="/log" className="flex shrink-0 items-center gap-2.5" aria-label="Spotter home">
          <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Zap className="size-4" />
          </span>
          <span className="font-display text-lg font-bold tracking-tight text-foreground">
            Spotter
          </span>
        </Link>
        <div className="flex shrink-0 items-center gap-1.5">
          <HeaderRestTimer />
          {hasEmailAccount ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleSignOut}
              className="h-9 gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <LogOut className="size-4" />
              <span>Log out</span>
            </Button>
          ) : (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="h-9 gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <Link to="/auth">
                <LogIn className="size-4" />
                <span>Sign in</span>
              </Link>
            </Button>
          )}
        </div>
      </header>

      <main className="flex-1 px-4 pb-28 pt-4">
        {storageMode === "local" && (
          <p className="mb-4 rounded-xl border border-border/60 bg-card/70 px-3.5 py-2.5 text-xs text-muted-foreground">
            Guest mode: your entries are saved on this device.
          </p>
        )}
        <Outlet />
        {!smsConnected && !smsDismissed && (
          <section
            role="status"
            aria-label="SMS workout logging setup"
            className="mt-6 rounded-2xl border border-border/80 bg-card p-4 text-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 font-display text-sm font-semibold text-foreground">
                  <MessageSquare className="size-4 text-primary" />
                  Enable text logging
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Send <span className="font-semibold text-foreground">START</span> via SMS to log
                  sets by text.
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground/85">
                  {smsHref
                    ? "Runs on a Linq sandbox and only supports approved test numbers — not every phone number is supported."
                    : SMS_FALLBACK_TEXT}
                </p>
              </div>
              <button
                type="button"
                onClick={dismissSmsPrompt}
                aria-label="Dismiss SMS setup"
                className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            {smsHref && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button asChild size="sm" className="h-8 rounded-xl px-3 text-xs font-semibold">
                  <a href={smsHref} onClick={markSmsConnected}>
                    Send START via SMS
                  </a>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={markSmsConnected}
                  className="h-8 rounded-xl px-3 text-xs text-muted-foreground hover:text-foreground"
                >
                  I've already sent START
                </Button>
              </div>
            )}
          </section>
        )}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md border-t border-border bg-card/95 backdrop-blur">
        <ul className="grid grid-cols-4">
          {tabs.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link
                to={to}
                className="flex flex-col items-center gap-1 py-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                activeProps={{ className: "text-primary" }}
              >
                <Icon className="size-5" />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
