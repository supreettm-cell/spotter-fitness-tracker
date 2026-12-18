import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { StorageMode } from "@/lib/tracker-store";

type TrackerSession =
  | { status: "loading"; storageMode: null; user: null }
  | { status: "ready"; storageMode: StorageMode; user: User | null };

const SessionContext = createContext<TrackerSession | undefined>(undefined);

export function TrackerSessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<TrackerSession>({
    status: "loading",
    storageMode: null,
    user: null,
  });
  const starting = useRef(false);
  const mounted = useRef(false);

  const ensureSession = useCallback(async () => {
    if (starting.current) return;
    starting.current = true;
    try {
      const { data: current, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;

      if (current.session?.user) {
        if (mounted.current) {
          setSession({ status: "ready", storageMode: "cloud", user: current.session.user });
        }
        return;
      }

      const { data, error } = await supabase.auth.signInAnonymously();
      if (error || !data.session?.user)
        throw error ?? new Error("Anonymous sign-in is unavailable");
      if (mounted.current)
        setSession({ status: "ready", storageMode: "cloud", user: data.session.user });
    } catch {
      // If anonymous auth is unavailable, the tracker uses persistent device storage instead.
      if (mounted.current) setSession({ status: "ready", storageMode: "local", user: null });
    } finally {
      starting.current = false;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void ensureSession();

    const { data } = supabase.auth.onAuthStateChange((event, authSession) => {
      if (authSession?.user) {
        setSession({ status: "ready", storageMode: "cloud", user: authSession.user });
      } else if (event === "SIGNED_OUT") {
        setSession({ status: "loading", storageMode: null, user: null });
        // Supabase auth methods must not be awaited inside its own state-change callback.
        window.setTimeout(() => void ensureSession(), 0);
      }
    });

    return () => {
      mounted.current = false;
      data.subscription.unsubscribe();
    };
  }, [ensureSession]);

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function useTrackerSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useTrackerSession must be used inside TrackerSessionProvider");
  return session;
}
