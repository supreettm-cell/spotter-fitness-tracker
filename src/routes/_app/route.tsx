import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Drumstick, Dumbbell, LineChart, LogIn, LogOut, Zap } from "lucide-react";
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
  const [showSmsFallback, setShowSmsFallback] = useState(false);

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
          {smsHref ? (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-8 rounded-full border-primary/20 px-3 text-xs font-bold hover:border-primary/50"
            >
              <a href={smsHref}>Text START</a>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setShowSmsFallback((prev) => !prev);
                toast.info(SMS_FALLBACK_TEXT);
              }}
              title={SMS_FALLBACK_TEXT}
              aria-label="Text START (SMS number not configured)"
              className="h-8 rounded-full border-primary/20 px-3 text-xs font-bold hover:border-primary/50"
            >
              Text START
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
        {!smsHref && showSmsFallback && (
          <p
            role="status"
            className="mb-4 rounded-2xl border border-primary/20 bg-card px-4 py-3 text-sm text-muted-foreground"
          >
            {SMS_FALLBACK_TEXT}
          </p>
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
                className="flex flex-col items-center gap-1 py-3 text-xs font-semibold text-muted-foreground transition-colors"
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
