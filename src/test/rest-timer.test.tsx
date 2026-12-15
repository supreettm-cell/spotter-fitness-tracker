// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_REST_SECONDS,
  HeaderRestTimer,
  REST_DURATION_STORAGE_KEY,
  REST_END_TIME_STORAGE_KEY,
  RestTimerProvider,
  useRestTimer,
} from "@/components/rest-timer";
import { toast } from "sonner";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

function TestHarness() {
  const { durationSeconds, remainingSeconds, setDurationSeconds, startTimer, cancelTimer } =
    useRestTimer();
  return (
    <div>
      <span data-testid="duration">{durationSeconds}</span>
      <span data-testid="remaining">{remainingSeconds ?? "idle"}</span>
      <button type="button" onClick={() => setDurationSeconds(60)}>
        Set 60
      </button>
      <button type="button" onClick={() => startTimer()}>
        Start
      </button>
      <button type="button" onClick={() => cancelTimer()}>
        Cancel
      </button>
      <HeaderRestTimer />
    </div>
  );
}

describe("RestTimerProvider & HeaderRestTimer", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
  });

  function getByTestId(id: string): HTMLElement {
    const el = container.querySelector(`[data-testid="${id}"]`);
    if (!el) throw new Error(`Missing testid: ${id}`);
    return el as HTMLElement;
  }

  function clickButton(label: string) {
    const btn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === label);
    if (!btn) throw new Error(`Missing button: ${label}`);
    btn.click();
  }

  it("defaults to 90s, starts manually, restarts, and cancels cleanly", () => {
    act(() => {
      root.render(
        <RestTimerProvider>
          <TestHarness />
        </RestTimerProvider>,
      );
    });

    expect(getByTestId("duration").textContent).toBe(String(DEFAULT_REST_SECONDS));
    expect(getByTestId("remaining").textContent).toBe("idle");

    act(() => {
      clickButton("Start");
    });
    expect(getByTestId("remaining").textContent).toBe("90");
    expect(container.textContent).toContain("01:30");
    expect(localStorage.getItem(REST_END_TIME_STORAGE_KEY)).not.toBeNull();

    // Changing duration does not affect running timer
    act(() => {
      clickButton("Set 60");
    });
    expect(getByTestId("duration").textContent).toBe("60");
    expect(getByTestId("remaining").textContent).toBe("90");

    // Restarting uses new duration (60s)
    act(() => {
      clickButton("Start");
    });
    expect(getByTestId("remaining").textContent).toBe("60");
    expect(container.textContent).toContain("01:00");

    // Cancel clears active state and localStorage
    act(() => {
      clickButton("Cancel");
    });
    expect(getByTestId("remaining").textContent).toBe("idle");
    expect(localStorage.getItem(REST_END_TIME_STORAGE_KEY)).toBeNull();
  });

  it("restores active timer from localStorage and ignores expired timers", () => {
    const futureEnd = Date.now() + 45_000;
    localStorage.setItem(REST_DURATION_STORAGE_KEY, "120");
    localStorage.setItem(REST_END_TIME_STORAGE_KEY, String(futureEnd));

    act(() => {
      root.render(
        <RestTimerProvider>
          <TestHarness />
        </RestTimerProvider>,
      );
    });

    expect(getByTestId("duration").textContent).toBe("120");
    expect(getByTestId("remaining").textContent).toBe("45");

    act(() => {
      root.unmount();
    });
    root = createRoot(container);

    // Expired timer should not restart or fire toast
    localStorage.setItem(REST_END_TIME_STORAGE_KEY, String(Date.now() - 5_000));
    act(() => {
      root.render(
        <RestTimerProvider>
          <TestHarness />
        </RestTimerProvider>,
      );
    });
    expect(getByTestId("remaining").textContent).toBe("idle");
    expect(localStorage.getItem(REST_END_TIME_STORAGE_KEY)).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("fires Sonner toast on completion and clears active state", () => {
    act(() => {
      root.render(
        <RestTimerProvider>
          <TestHarness />
        </RestTimerProvider>,
      );
    });

    act(() => {
      clickButton("Set 60");
    });
    act(() => {
      clickButton("Start");
    });

    act(() => {
      vi.advanceTimersByTime(60_500);
    });

    expect(getByTestId("remaining").textContent).toBe("idle");
    expect(localStorage.getItem(REST_END_TIME_STORAGE_KEY)).toBeNull();
    expect(toast.success).toHaveBeenCalledTimes(1);
  });
});
