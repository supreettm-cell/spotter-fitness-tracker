import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Drumstick, Dumbbell, LineChart, LogIn, LogOut, MessageSquare, X, Zap } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { TrackerSessionProvider, useTrackerSession } from "@/components/tracker-session";
import { HeaderRestTimer, RestTimerProvider } from "@/components/rest-timer";
import { buildSmsStartHref, getLinqPhoneNumber, SMS_FALLBACK_TEXT } from "@/lib/sms";
import { useActiveWorkoutSession } from "@/lib/workout-session";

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
  const activeSession = useActiveWorkoutSession(user?.id);
  const hasEmailAccount = Boolean(user && !user.is_anonymous);
  const configuredPhone =
    loaderData?.linqPhoneNumber ?? import.meta.env["VITE_LINQ_PHONE_NUMBER"] ?? null;
  const smsHref = buildSmsStartHref(configuredPhone);
  type SmsStatus = "not_connected" | "awaiting_confirmation" | "connected";

  const [smsStatus, setSmsStatus] = useState<SmsStatus>(() => {
    if (typeof window === "undefined") return "not_connected";
    const stored = window.localStorage.getItem("spotter_sms_status");
    if (stored === "awaiting_confirmation" || stored === "connected") return stored;
    if (window.localStorage.getItem("spotter_sms_connected") === "1") return "connected";
    return "not_connected";
  });
  const [smsSettingsOpen, setSmsSettingsOpen] = useState(false);

  function updateSmsStatus(next: SmsStatus) {
    setSmsStatus(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("spotter_sms_status", next);
      if (next === "connected") {
        window.localStorage.setItem("spotter_sms_connected", "1");
      } else {
        window.localStorage.removeItem("spotter_sms_connected");
      }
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
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setSmsSettingsOpen((prev) => !prev)}
            aria-expanded={smsSettingsOpen}
            aria-label="SMS logging settings"
            title="SMS logging settings"
            className="size-9 text-muted-foreground hover:text-foreground"
          >
            <MessageSquare className="size-4" />
          </Button>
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
        {activeSession && (
          <div
            role="status"
            aria-label="Workout in progress"
            className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-primary/50 bg-primary/10 px-3.5 py-2.5"
          >
            <div className="min-w-0">
              <p className="truncate text-xs font-bold uppercase tracking-wide text-primary">
                Workout in progress
              </p>
              <p className="truncate text-sm font-semibold text-foreground">
                {activeSession.dayName}
              </p>
            </div>
            <Button asChild size="sm" className="min-h-[44px] shrink-0 rounded-xl px-4 text-xs font-bold">
              <Link to="/log" search={{ planDay: activeSession.dayIndex }}>
                Resume
              </Link>
            </Button>
          </div>
        )}
        <Outlet />
        {smsSettingsOpen && (
          <section
            role="status"
            aria-label="SMS workout logging settings"
            className="mt-6 rounded-2xl border border-border/80 bg-card p-4 text-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="flex items-center gap-1.5 font-display text-sm font-semibold text-foreground">
                    <MessageSquare className="size-4 text-primary" />
                    SMS workout logging
                  </p>
                  <span
                    className={
                      smsStatus === "connected"
                        ? "rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-semibold text-primary"
                        : smsStatus === "awaiting_confirmation"
                          ? "rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-foreground"
                          : "rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground"
                    }
                  >
                    {smsStatus === "connected"
                      ? "Connected"
                      : smsStatus === "awaiting_confirmation"
                        ? "Awaiting confirmation"
                        : "Not connected"}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {smsStatus === "connected"
                    ? "Your phone is marked as connected for SMS workout logging. You can review instructions or reset this status below."
                    : smsStatus === "awaiting_confirmation"
                      ? "Once you have sent START and received a reply from Spotter, confirm your connection below."
                      : "Send START via SMS to connect text-based workout logging."}
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground/85">
                  {smsHref
                    ? "Runs on a Linq sandbox and only supports approved test numbers — not every phone number is supported."
                    : SMS_FALLBACK_TEXT}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSmsSettingsOpen(false)}
                aria-label="Close SMS settings"
                className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {smsHref && smsStatus !== "connected" && (
                <Button asChild size="sm" className="h-8 rounded-xl px-3 text-xs font-semibold">
                  <a
                    href={smsHref}
                    onClick={() => {
                      if (smsStatus === "not_connected") {
                        updateSmsStatus("awaiting_confirmation");
                      }
                    }}
                  >
                    Send START via SMS
                  </a>
                </Button>
              )}
              {smsStatus === "awaiting_confirmation" && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => updateSmsStatus("connected")}
                  className="h-8 rounded-xl px-3 text-xs font-semibold"
                >
                  Confirm connected
                </Button>
              )}
              {smsStatus !== "not_connected" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => updateSmsStatus("not_connected")}
                  className="h-8 rounded-xl px-3 text-xs text-muted-foreground hover:text-foreground"
                >
                  Reset status
                </Button>
              )}
            </div>
          </section>
        )}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md border-t border-border bg-card/95 backdrop-blur">
        <ul className="grid grid-cols-4">
          {tabs.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link
                to={to}
                className="flex min-h-[44px] flex-col items-center justify-center gap-1 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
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
