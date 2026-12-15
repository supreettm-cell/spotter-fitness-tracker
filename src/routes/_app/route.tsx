import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, CheckCircle2, Drumstick, Dumbbell, LineChart, LogIn, LogOut, MessageSquare, X, Zap } from "lucide-react";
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
  const [showSmsPanel, setShowSmsPanel] = useState(false);
  const [smsConnected, setSmsConnected] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("spotter_sms_connected") === "1";
  });

  function markSmsConnected() {
    setSmsConnected(true);
    setShowSmsPanel(false);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("spotter_sms_connected", "1");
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
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border bg-background/90 px-4 py-3 backdrop-blur">
        <Link to="/log" className="flex items-center gap-2" aria-label="Spotter home">
          <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Zap className="size-4" />
          </span>
          <span className="font-display text-lg font-bold">Spotter</span>
        </Link>
        <div className="flex items-center gap-2">
          {smsConnected ? (
            <span
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 text-xs font-semibold text-primary"
              title="SMS workout logging connected"
            >
              <CheckCircle2 className="size-3.5" />
              <span className="hidden sm:inline">SMS active</span>
            </span>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowSmsPanel((prev) => !prev)}
              aria-expanded={showSmsPanel}
              className="h-8 gap-1.5 rounded-full border-primary/25 px-3 text-xs font-bold hover:border-primary/50"
            >
              <MessageSquare className="size-3.5 text-primary" />
              Enable text logging
            </Button>
          )}
          <HeaderRestTimer />
          {hasEmailAccount ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleSignOut}
              className="gap-2 text-muted-foreground"
            >
              <LogOut className="size-4" /> Log out
            </Button>
          ) : (
            <Button asChild variant="ghost" size="sm" className="gap-2 text-muted-foreground">
              <Link to="/auth">
                <LogIn className="size-4" /> Sign in
              </Link>
            </Button>
          )}
        </div>
      </header>

      <main className="flex-1 px-4 pb-28 pt-4">
        {showSmsPanel && !smsConnected && (
          <section
            role="status"
            aria-label="SMS workout logging setup"
            className="mb-4 rounded-2xl border border-primary/25 bg-card p-4 text-sm shadow-sm animate-in fade-in slide-in-from-top-1 duration-150"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <p className="font-display text-sm font-bold text-foreground">
                  Connect SMS workout logging
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Send <span className="font-bold text-foreground">START</span> via text message to
                  link your phone and log sets by SMS.
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground/90">
                  {smsHref
                    ? "Note: SMS logging runs on a Linq sandbox and only supports approved test numbers — not every phone number is supported."
                    : SMS_FALLBACK_TEXT}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSmsPanel(false)}
                aria-label="Dismiss SMS setup"
                className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            {smsHref && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button asChild size="sm" className="h-8 rounded-xl px-3 text-xs font-bold">
                  <a href={smsHref} onClick={markSmsConnected}>
                    Send START via SMS
                  </a>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={markSmsConnected}
                  className="h-8 rounded-xl px-3 text-xs text-muted-foreground"
                >
                  I've already sent START
                </Button>
              </div>
            )}
          </section>
        )}
        {storageMode === "local" && (
          <p className="mb-4 rounded-2xl bg-card px-4 py-3 text-sm text-muted-foreground">
            Guest mode: your entries are saved on this device.
          </p>
        )}
        <Outlet />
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
