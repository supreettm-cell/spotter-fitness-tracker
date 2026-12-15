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
  return `sms:${target}?body=START`;
}
