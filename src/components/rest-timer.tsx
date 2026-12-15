import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Timer, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export const REST_PRESETS = [30, 60, 90, 120, 180] as const;
export const DEFAULT_REST_SECONDS = 90;
export const REST_DURATION_STORAGE_KEY = "spotter:rest_duration_seconds";
export const REST_END_TIME_STORAGE_KEY = "spotter:rest_end_time_ms";

export function formatRestTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function readStoredDuration(): number {
  try {
    const raw = localStorage.getItem(REST_DURATION_STORAGE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 3600) {
        return parsed;
      }
    }
  } catch {
    // Ignore localStorage errors in restricted environments
  }
  return DEFAULT_REST_SECONDS;
}

function writeStoredDuration(seconds: number) {
  try {
    localStorage.setItem(REST_DURATION_STORAGE_KEY, String(seconds));
  } catch {
    // Ignore localStorage errors in restricted environments
  }
}

function readStoredEndTime(): number | null {
  try {
    const raw = localStorage.getItem(REST_END_TIME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredEndTime(endTimeMs: number | null) {
  try {
    if (endTimeMs === null) {
      localStorage.removeItem(REST_END_TIME_STORAGE_KEY);
    } else {
      localStorage.setItem(REST_END_TIME_STORAGE_KEY, String(endTimeMs));
    }
  } catch {
    // Ignore localStorage errors in restricted environments
  }
}

type RestTimerContextValue = {
  durationSeconds: number;
  remainingSeconds: number | null;
  setDurationSeconds: (seconds: number) => void;
  startTimer: (seconds?: number) => void;
  cancelTimer: () => void;
  addThirtySeconds: () => void;
};

const RestTimerContext = createContext<RestTimerContextValue | null>(null);

export function RestTimerProvider({ children }: { children: ReactNode }) {
  const [durationSeconds, setDurationState] = useState<number>(DEFAULT_REST_SECONDS);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const endTimeRef = useRef<number | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTimerInterval = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const beginCountdown = useCallback(
    (endTimeMs: number) => {
      clearTimerInterval();
      endTimeRef.current = endTimeMs;
      writeStoredEndTime(endTimeMs);

      const initialRemaining = Math.max(0, Math.ceil((endTimeMs - Date.now()) / 1000));
      if (initialRemaining <= 0) {
        endTimeRef.current = null;
        writeStoredEndTime(null);
        setRemainingSeconds(null);
        return;
      }
      setRemainingSeconds(initialRemaining);

      intervalRef.current = setInterval(() => {
        if (endTimeRef.current === null) return;
        const nextRemaining = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
        if (nextRemaining <= 0) {
          clearTimerInterval();
          endTimeRef.current = null;
          writeStoredEndTime(null);
          setRemainingSeconds(null);
          toast.success("Rest complete — next set!");
          return;
        }
        setRemainingSeconds((prev) => (prev === nextRemaining ? prev : nextRemaining));
      }, 250);
    },
    [clearTimerInterval],
  );

  const setDurationSeconds = useCallback((seconds: number) => {
    const clamped = Math.max(1, Math.min(3600, Math.floor(seconds)));
    setDurationState(clamped);
    writeStoredDuration(clamped);
  }, []);

  const startTimer = useCallback(
    (seconds?: number) => {
      const targetSeconds = seconds ?? durationSeconds;
      const clamped = Math.max(1, Math.min(3600, Math.floor(targetSeconds)));
      beginCountdown(Date.now() + clamped * 1000);
    },
    [beginCountdown, durationSeconds],
  );

  const cancelTimer = useCallback(() => {
    clearTimerInterval();
    endTimeRef.current = null;
    writeStoredEndTime(null);
    setRemainingSeconds(null);
  }, [clearTimerInterval]);

  const addThirtySeconds = useCallback(() => {
    if (endTimeRef.current === null) return;
    const nextEndTime = endTimeRef.current + 30_000;
    endTimeRef.current = nextEndTime;
    writeStoredEndTime(nextEndTime);
    const nextRemaining = Math.max(0, Math.ceil((nextEndTime - Date.now()) / 1000));
    setRemainingSeconds(nextRemaining);
  }, []);

  useEffect(() => {
    setDurationState(readStoredDuration());
    const savedEndTime = readStoredEndTime();
    if (savedEndTime !== null) {
      if (savedEndTime > Date.now()) {
        beginCountdown(savedEndTime);
      } else {
        writeStoredEndTime(null);
      }
    }
    return () => clearTimerInterval();
  }, [beginCountdown, clearTimerInterval]);

  return (
    <RestTimerContext.Provider
      value={{
        durationSeconds,
        remainingSeconds,
        setDurationSeconds,
        startTimer,
        cancelTimer,
        addThirtySeconds,
      }}
    >
      {children}
    </RestTimerContext.Provider>
  );
}

export function useRestTimer() {
  const ctx = useContext(RestTimerContext);
  if (!ctx) {
    throw new Error("useRestTimer must be used within a RestTimerProvider");
  }
  return ctx;
}

export function HeaderRestTimer() {
  const { durationSeconds, remainingSeconds, setDurationSeconds, startTimer, cancelTimer, addThirtySeconds } =
    useRestTimer();
  const [open, setOpen] = useState(false);
  const [customInput, setCustomInput] = useState(() => String(durationSeconds));

  useEffect(() => {
    setCustomInput(String(durationSeconds));
  }, [durationSeconds]);

  function handleCustomChange(raw: string) {
    const digits = raw.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
    setCustomInput(digits);
    if (digits !== "") {
      const parsed = Number(digits);
      if (parsed >= 1 && parsed <= 3600) {
        setDurationSeconds(parsed);
      }
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={remainingSeconds !== null ? "secondary" : "ghost"}
          size="sm"
          aria-label={
            remainingSeconds !== null
              ? `Rest timer ${formatRestTime(remainingSeconds)}`
              : "Open rest timer"
          }
          className="h-8 gap-1.5 rounded-full px-2.5 text-xs font-semibold"
        >
          <Timer className={`size-4 ${remainingSeconds !== null ? "text-primary" : "text-muted-foreground"}`} />
          {remainingSeconds !== null && (
            <span className="font-mono font-bold tabular-nums text-primary">
              {formatRestTime(remainingSeconds)}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3 rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold">Rest timer</span>
          {remainingSeconds !== null && (
            <span className="font-mono text-base font-bold tabular-nums text-primary">
              {formatRestTime(remainingSeconds)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Rest duration presets">
          {REST_PRESETS.map((seconds) => {
            const selected = durationSeconds === seconds;
            return (
              <button
                key={seconds}
                type="button"
                onClick={() => setDurationSeconds(seconds)}
                aria-pressed={selected}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  selected
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-muted-foreground hover:text-foreground"
                }`}
              >
                {seconds}s
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <Input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label="Custom rest duration in seconds"
            placeholder="Seconds"
            value={customInput}
            onChange={(e) => handleCustomChange(e.target.value)}
            className="h-9 rounded-xl text-sm"
          />
          <span className="shrink-0 text-xs text-muted-foreground">sec</span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => {
              startTimer();
              setOpen(false);
            }}
            className="flex-1 rounded-xl font-semibold"
          >
            {remainingSeconds !== null ? "Restart" : "Start"}
          </Button>
          {remainingSeconds !== null && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={addThirtySeconds}
                className="rounded-xl font-semibold"
              >
                +30s
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  cancelTimer();
                  setOpen(false);
                }}
                aria-label="Cancel rest timer"
                className="rounded-xl text-muted-foreground hover:text-destructive"
              >
                <X className="size-4" />
              </Button>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
