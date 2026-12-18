import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  defaultMessageHandler,
  getSpotterChatMessages,
  getSpotterIngestEvents,
} from "@/lib/message-handler";
import { handleBrainPost, Route as BrainRoute } from "@/routes/api/brain";
import { handleHealthGet, Route as HealthRoute } from "@/routes/api/health";
import { handleTurnsGet, Route as TurnsRoute } from "@/routes/api/turns";

const ENV_KEYS = ["LINQ_PHONE_NUMBER", "NEBIUS_API_KEY", "MS_INGEST_KEY"] as const;

describe("GET /api/health", () => {
  const originalEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      originalEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const value = originalEnv[key];
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it("wires GET handler on the /api/health server route", () => {
    const serverConfig = HealthRoute.options.server as
      | { handlers?: { GET?: unknown } }
      | undefined;
    expect(typeof serverConfig?.handlers?.GET).toBe("function");
  });

  it("returns HTTP 200 with { ok: true } when env vars are unset", async () => {
    const response = await handleHealthGet();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");

    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true });
  });

  it("treats whitespace-only env vars as unconfigured", async () => {
    process.env["LINQ_PHONE_NUMBER"] = "   ";
    process.env["NEBIUS_API_KEY"] = "";
    process.env["MS_INGEST_KEY"] = "\t";

    const response = await handleHealthGet();
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true });
  });

  it("never leaks secret values when configured", async () => {
    process.env["LINQ_PHONE_NUMBER"] = "+15558675309";
    process.env["NEBIUS_API_KEY"] = "secret-nebius-token-12345";
    process.env["MS_INGEST_KEY"] = "secret-ingest-key-67890";

    const response = await handleHealthGet();
    expect(response.status).toBe(200);

    const rawText = await response.clone().text();
    expect(rawText).not.toContain("+15558675309");
    expect(rawText).not.toContain("secret-nebius-token-12345");
    expect(rawText).not.toContain("secret-ingest-key-67890");

    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true });
  });
});

describe("GET /api/turns", () => {
  it("wires GET handler on the /api/turns server route", () => {
    const serverConfig = TurnsRoute.options.server as
      | { handlers?: { GET?: unknown } }
      | undefined;
    expect(typeof serverConfig?.handlers?.GET).toBe("function");
  });

  it("returns HTTP 200 with 5 realistic redacted Spotter conversation turns and zero PII", async () => {
    const mockTurns = [
      {
        sender_hash: "u_0123456789abcdef01234567",
        direction: "in",
        parsed: { kind: "start" },
        created_at: "2026-12-14T08:15:00.000Z",
      },
      {
        sender_hash: "u_0123456789abcdef01234567",
        direction: "out",
        parsed: { kind: "start" },
        created_at: "2026-12-14T08:15:01.000Z",
      },
      {
        sender_hash: "u_0123456789abcdef01234567",
        direction: "in",
        parsed: { kind: "workout", exercise: "Bench press", sets: 3, reps: 10, weight: 60, unit: "kg" },
        created_at: "2026-12-14T08:32:00.000Z",
      },
      {
        sender_hash: "u_0123456789abcdef01234567",
        direction: "out",
        parsed: { kind: "workout", exercise: "Bench press", sets: 3, reps: 10, weight: 60, unit: "kg" },
        created_at: "2026-12-14T08:32:01.000Z",
      },
      {
        sender_hash: "u_fedcba9876543210fedcba98",
        direction: "in",
        parsed: { kind: "food", items: [{ name: "eggs", quantity: 2 }] },
        created_at: "2026-12-14T09:10:00.000Z",
      },
    ];

    const mockDb = {
      from: () => ({
        select: () => ({
          order: () => ({
            limit: async () => ({ data: mockTurns, error: null }),
          }),
        }),
      }),
    } as unknown as Parameters<typeof handleTurnsGet>[0];

    const response = await handleTurnsGet(mockDb);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");

    const rawText = await response.clone().text();
    // Ensure zero phone numbers, email addresses, or raw workout/food bodies appear in payload
    expect(rawText).not.toMatch(/\+\d{1,3}[\s-]?\(?\d{3}\)?[\s-]?\d{3}[\s-]?\d{4}/);
    expect(rawText).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    expect(rawText).not.toContain("Bench press");
    expect(rawText).not.toContain("eggs");

    const payload = (await response.json()) as {
      turns: Array<{
        sender_hash: string;
        direction: string;
        summary: string;
        created_at: string;
      }>;
    };

    expect(Array.isArray(payload.turns)).toBe(true);
    expect(payload.turns).toHaveLength(5);

    for (const turn of payload.turns) {
      expect(turn.sender_hash).toMatch(/^u_/);
      expect(["in", "out"]).toContain(turn.direction);
      expect(turn.summary.length).toBeGreaterThan(0);
      expect(Number.isNaN(Date.parse(turn.created_at))).toBe(false);
    }
  });
});

describe("POST /api/brain", () => {
  const originalIngestKey = process.env["MS_INGEST_KEY"];

  beforeEach(() => {
    defaultMessageHandler.reset();
    delete process.env["MS_INGEST_KEY"];
  });

  afterEach(() => {
    if (originalIngestKey === undefined) {
      delete process.env["MS_INGEST_KEY"];
    } else {
      process.env["MS_INGEST_KEY"] = originalIngestKey;
    }
  });

  it("wires POST handler on the /api/brain server route", () => {
    const serverConfig = BrainRoute.options.server as
      | { handlers?: { POST?: unknown } }
      | undefined;
    expect(typeof serverConfig?.handlers?.POST).toBe("function");
  });

  it("returns 400 when JSON is invalid or text is missing", async () => {
    const badJsonRes = await handleBrainPost({
      request: new Request("http://localhost/api/brain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-json",
      }),
    });
    expect(badJsonRes.status).toBe(400);

    const missingTextRes = await handleBrainPost({
      request: new Request("http://localhost/api/brain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId: "test-1", text: "   " }),
      }),
    });
    expect(missingTextRes.status).toBe(400);
  });

  it("parses a workout log in web-test mode with mocked Supabase", async () => {
    const insertedTurns: Array<Record<string, unknown>> = [];
    const mockDb = {
      from: () => ({
        insert: async (row: Record<string, unknown>) => {
          insertedTurns.push(row);
          return { error: null };
        },
      }),
    } as unknown as Parameters<typeof handleBrainPost>[1];

    const response = await handleBrainPost(
      {
        request: new Request("http://localhost/api/brain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: "Bench press 3x10 60kg",
          }),
        }),
      },
      mockDb,
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      reply: string;
      saved: boolean;
      parsed: {
        kind: string;
        exercise: string;
        sets: number;
        reps: number;
        weight: number;
        unit: string;
      };
    };

    expect(body.saved).toBe(true);
    expect(body.parsed).toEqual({
      kind: "workout",
      exercise: "Bench press",
      sets: 3,
      reps: 10,
      weight: 60,
      unit: "kg",
    });
    expect(body.reply).toContain("3x10");
    expect(body.reply).toContain("60kg");
    expect(insertedTurns).toHaveLength(2);
  });

  it("parses a meal log and never exposes MS_INGEST_KEY", async () => {
    process.env["MS_INGEST_KEY"] = "super-secret-ingest-key";
    const mockDb = {
      from: () => ({
        insert: async () => ({ error: null }),
      }),
    } as unknown as Parameters<typeof handleBrainPost>[1];

    const response = await handleBrainPost(
      {
        request: new Request("http://localhost/api/brain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: "2 eggs and dal",
          }),
        }),
      },
      mockDb,
    );

    expect(response.status).toBe(200);
    const rawText = await response.clone().text();
    expect(rawText).not.toContain("super-secret-ingest-key");

    const body = (await response.json()) as {
      reply: string;
      saved: boolean;
      parsed: {
        kind: string;
        items: Array<{ name: string; quantity: number }>;
      };
    };

    expect(body.saved).toBe(true);
    expect(body.parsed.kind).toBe("food");
    expect(body.parsed.items).toEqual([
      { name: "eggs", quantity: 2 },
      { name: "dal", quantity: 1 },
    ]);
    expect(body.reply).toContain("eggs");
  });
});
