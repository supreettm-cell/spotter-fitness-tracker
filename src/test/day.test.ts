import { describe, expect, it } from "vitest";
import { goalPercent } from "@/lib/day";

describe("goalPercent", () => {
  it("computes percent of goal", () => expect(goalPercent(60, 120)).toBe(50));
  it("caps at 100 when goal exceeded", () => expect(goalPercent(200, 120)).toBe(100));
  it("returns 0 for a non-positive goal", () => expect(goalPercent(50, 0)).toBe(0));
});
