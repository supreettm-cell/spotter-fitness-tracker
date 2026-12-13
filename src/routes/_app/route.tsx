import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Drumstick, Dumbbell, LineChart, LogIn, LogOut, Zap } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { TrackerSessionProvider, useTrackerSession } from "@/components/tracker-session";

export const Route = createFileRoute("/_app")({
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
      <AppLayout />
    </TrackerSessionProvider>
  );
}

function AppLayout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { storageMode, user } = useTrackerSession();
  const hasEmailAccount = Boolean(user && !user.is_anonymous);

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
        {hasEmailAccount ? (
          <Button variant="ghost" size="sm" onClick={handleSignOut} className="gap-2 text-muted-foreground">
            <LogOut className="size-4" /> Log out
          </Button>
        ) : (
          <Button asChild variant="ghost" size="sm" className="gap-2 text-muted-foreground">
            <Link to="/auth">
              <LogIn className="size-4" /> Sign in
            </Link>
          </Button>
        )}
      </header>

      <main className="flex-1 px-4 pb-28 pt-4">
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
