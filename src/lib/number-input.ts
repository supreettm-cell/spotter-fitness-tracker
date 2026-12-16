/** Keeps digits only and drops leading zeros ("007" -> "7"). */
export function sanitizeWholeNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  return digits.replace(/^0+(?=\d)/, "");
}

/** Keeps digits and one decimal point and drops leading zeros ("012.5" -> "12.5"). */
export function sanitizeDecimal(raw: string): string {
  let cleaned = raw.replace(/[^0-9.]/g, "");
  const dotIndex = cleaned.indexOf(".");
  if (dotIndex !== -1) {
    cleaned = cleaned.slice(0, dotIndex + 1) + cleaned.slice(dotIndex + 1).replace(/\./g, "");
  }
  if (!cleaned) return "";
  return cleaned.replace(/^0+(?=\d)/, "");
}
