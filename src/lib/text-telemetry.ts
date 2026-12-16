export interface TelemetryEvent {
  event: string;
  senderHash: string;
  kind?: string;
}

/**
 * Isolated telemetry hook for Merry Shipmas (MS_INGEST_KEY / X-MS-Ingest-Key).
 * Currently a no-op because the Merry Shipmas ingest endpoint URL and payload
 * schema were not found in the challenge docs.
 */
export async function sendTelemetry(_event: TelemetryEvent): Promise<boolean> {
  const ingestKey = process.env["MS_INGEST_KEY"]?.trim();
  if (!ingestKey) {
    return false;
  }
  return false;
}
