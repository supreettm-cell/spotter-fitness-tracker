import { createServerFn } from "@tanstack/react-start";

export const SMS_FALLBACK_TEXT =
  "SMS texting isn't linked yet (LINQ_PHONE_NUMBER is unset). You can log lifts and protein directly in Spotter.";

/**
 * Builds an SMS/iMessage `sms:` URI pre-filled with `START` when a phone number is configured.
 * Returns `null` when the configured number is missing or empty.
 */
export function buildSmsStartHref(phoneNumber?: string | null): string | null {
  if (!phoneNumber) return null;
  const trimmed = phoneNumber.trim();
  if (!trimmed) return null;

  const normalized = trimmed.replace(/[^\d+]/g, "");
  const target = normalized || trimmed;
  // `?&body=` opens a pre-filled draft on both iPhone and Android.
  return `sms:${target}?&body=START`;
}

/** The configured Linq number, read on the server; `null` when none is set. */
export const getLinqPhoneNumber = createServerFn({ method: "GET" }).handler(() => {
  const raw = process.env["LINQ_PHONE_NUMBER"] ?? process.env["VITE_LINQ_PHONE_NUMBER"] ?? "";
  return raw.trim() || null;
});
