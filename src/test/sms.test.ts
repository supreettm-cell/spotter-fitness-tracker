import { describe, expect, it } from "vitest";
import { buildSmsStartHref, SMS_FALLBACK_TEXT } from "@/lib/sms";

describe("Text START SMS helper", () => {
  it("builds an SMS/iMessage link when LINQ_PHONE_NUMBER is set", () => {
    expect(buildSmsStartHref("+15551234567")).toBe("sms:+15551234567?&body=START");
    expect(buildSmsStartHref("+1 (555) 123-4567")).toBe("sms:+15551234567?&body=START");
  });

  it("returns null when LINQ_PHONE_NUMBER is unset or blank", () => {
    expect(buildSmsStartHref(undefined)).toBeNull();
    expect(buildSmsStartHref(null)).toBeNull();
    expect(buildSmsStartHref("")).toBeNull();
    expect(buildSmsStartHref("   ")).toBeNull();
  });

  it("provides clear fallback text when unset", () => {
    expect(SMS_FALLBACK_TEXT).toContain("LINQ_PHONE_NUMBER");
  });
});
