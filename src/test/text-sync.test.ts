import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { processSpotterTurn } from "@/lib/text-turns";
import { handleTextSyncGet, resetTextSyncRateLimit } from "@/routes/api/text-sync";
import { handleTextSyncAckPost } from "@/routes/api/text-sync/ack";

interface FakeUserRow {
  phone_hash: string;
  link_code: string | null;
}

interface FakeTurnRow {
  id: string;
  sender_hash: string;
  direction: "in" | "out";
  body: string;
  parsed: unknown;
  created_at: string;
  synced_at: string | null;
}

function createSyncMockDb(initial?: { users?: FakeUserRow[]; turns?: FakeTurnRow[] }) {
  const users: FakeUserRow[] = [...(initial?.users ?? [])];
  const turns: FakeTurnRow[] = [...(initial?.turns ?? [])];

  const db = {
    from(table: string) {
      if (table === "text_users") {
        let eqCol = "";
        let eqVal = "";
        const builder = {
          select() {
            return builder;
          },
          eq(col: string, val: string) {
            eqCol = col;
            eqVal = val;
            return builder;
          },
          async maybeSingle() {
            const found = users.find((u) => (u as unknown as Record<string, unknown>)[eqCol] === eqVal) ?? null;
            return { data: found, error: null };
          },
          async upsert(row: FakeUserRow) {
            const idx = users.findIndex((u) => u.phone_hash === row.phone_hash);
            if (idx >= 0) {
              users[idx] = { ...users[idx], ...row };
            } else {
              users.push(row);
            }
            return { error: null };
          },
        };
        return builder;
      }

      if (table === "chat_turns") {
        let filters: Array<(t: FakeTurnRow) => boolean> = [];
        let updatePatch: Partial<FakeTurnRow> | null = null;

        const builder = {
          select() {
            return builder;
          },
          eq(col: string, val: unknown) {
            filters.push((t) => (t as unknown as Record<string, unknown>)[col] === val);
            return builder;
          },
          is(col: string, val: unknown) {
            filters.push((t) => (t as unknown as Record<string, unknown>)[col] === val);
            return builder;
          },
          in(col: string, vals: unknown[]) {
            filters.push((t) => vals.includes((t as unknown as Record<string, unknown>)[col]));
            if (updatePatch) {
              for (const t of turns) {
                if (filters.every((fn) => fn(t))) {
                  Object.assign(t, updatePatch);
                }
              }
              return Promise.resolve({ error: null });
            }
            return builder;
          },
          order() {
            const data = turns.filter((t) => filters.every((fn) => fn(t)));
            return Promise.resolve({ data, error: null });
          },
          update(patch: Partial<FakeTurnRow>) {
            updatePatch = patch;
            return builder;
          },
          async insert(row: Omit<FakeTurnRow, "id" | "created_at" | "synced_at">) {
            turns.push({
              id: `turn_${turns.length + 1}`,
              created_at: new Date().toISOString(),
              synced_at: null,
              ...row,
            });
            return { error: null };
          },
        };
        return builder;
      }

      throw new Error(`Unexpected table ${table}`);
    },
  } as unknown as SupabaseClient;

  return { db, users, turns };
}

describe("text-sync", () => {
  beforeEach(() => {
    resetTextSyncRateLimit();
  });

  it("creates a 6-char link code on START and includes it in the welcome reply", async () => {
    const { db, users } = createSyncMockDb();
    const res = await processSpotterTurn({
      senderHash: "u_alice",
      text: "START",
      db,
    });

    expect(res.saved).toBe(true);
    expect(users).toHaveLength(1);
    const code = users[0]?.link_code;
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect(res.reply).toContain(`Your link code: ${code}.`);
    expect(res.reply).toContain("Hey, I'm Spotter, your gym buddy.");
  });

  it("replies with the sender's link code on LINK", async () => {
    const { db } = createSyncMockDb({
      users: [{ phone_hash: "u_alice", link_code: "ABC234" }],
    });
    const res = await processSpotterTurn({
      senderHash: "u_alice",
      text: "LINK",
      db,
    });

    expect(res.saved).toBe(true);
    expect(res.parsed.kind).toBe("link");
    expect(res.reply).toBe(
      "Your link code: ABC234. Open spotter-fitness-tracker.vercel.app/log, tap Link texts and enter it to see everything in the app.",
    );
  });

  it("GET /api/text-sync returns only that code's unsynced workout/food items and 404 for unknown", async () => {
    const { db } = createSyncMockDb({
      users: [
        { phone_hash: "u_alice", link_code: "ABC234" },
        { phone_hash: "u_bob", link_code: "XYZ789" },
      ],
      turns: [
        {
          id: "t1",
          sender_hash: "u_alice",
          direction: "in",
          body: "squat 3x8 50kg",
          parsed: { kind: "workout", exercise: "squat", sets: 3, reps: 8, weight: 50, unit: "kg" },
          created_at: "2026-12-18T00:00:00Z",
          synced_at: null,
        },
        {
          id: "t2",
          sender_hash: "u_alice",
          direction: "in",
          body: "START",
          parsed: { kind: "start" },
          created_at: "2026-12-18T00:00:00Z",
          synced_at: null,
        },
        {
          id: "t3",
          sender_hash: "u_alice",
          direction: "in",
          body: "2 eggs",
          parsed: { kind: "food", items: [{ name: "eggs", quantity: 2 }] },
          created_at: "2026-12-18T00:01:00Z",
          synced_at: "2026-12-18T00:02:00Z",
        },
        {
          id: "t4",
          sender_hash: "u_bob",
          direction: "in",
          body: "bench 3x5 60kg",
          parsed: { kind: "workout", exercise: "bench", sets: 3, reps: 5, weight: 60, unit: "kg" },
          created_at: "2026-12-18T00:00:00Z",
          synced_at: null,
        },
      ],
    });

    const okRes = await handleTextSyncGet(
      new Request("http://localhost/api/text-sync?code=ABC234"),
      db,
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { items: Array<{ id: string; kind: string }> };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.id).toBe("t1");
    expect(body.items[0]?.kind).toBe("workout");

    const notFoundRes = await handleTextSyncGet(
      new Request("http://localhost/api/text-sync?code=NOPE99"),
      db,
    );
    expect(notFoundRes.status).toBe(404);
  });

  it("POST /api/text-sync/ack marks only that code's turns as synced", async () => {
    const { db, turns } = createSyncMockDb({
      users: [
        { phone_hash: "u_alice", link_code: "ABC234" },
        { phone_hash: "u_bob", link_code: "XYZ789" },
      ],
      turns: [
        {
          id: "t1",
          sender_hash: "u_alice",
          direction: "in",
          body: "squat 3x8 50kg",
          parsed: { kind: "workout", exercise: "squat", sets: 3, reps: 8, weight: 50, unit: "kg" },
          created_at: "2026-12-18T00:00:00Z",
          synced_at: null,
        },
        {
          id: "t2",
          sender_hash: "u_bob",
          direction: "in",
          body: "bench 3x5 60kg",
          parsed: { kind: "workout", exercise: "bench", sets: 3, reps: 5, weight: 60, unit: "kg" },
          created_at: "2026-12-18T00:00:00Z",
          synced_at: null,
        },
      ],
    });

    const ackRes = await handleTextSyncAckPost(
      new Request("http://localhost/api/text-sync/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: "ABC234", ids: ["t1", "t2"] }),
      }),
      db,
    );
    expect(ackRes.status).toBe(200);
    expect(turns.find((t) => t.id === "t1")?.synced_at).not.toBeNull();
    expect(turns.find((t) => t.id === "t2")?.synced_at).toBeNull();
  });

  it("demo sender gets no link code and GET /api/text-sync returns 404 for u_demo", async () => {
    const { db, users } = createSyncMockDb();

    const startRes = await processSpotterTurn({
      db,
      senderHash: "u_demo00000000000000000000",
      text: "START",
    });
    expect(startRes.reply).toBe("Texting links to your phone. Text START to +1 620 683 9270.");
    expect(users).toHaveLength(0);

    const linkRes = await processSpotterTurn({
      db,
      senderHash: "u_demo00000000000000000000",
      text: "LINK",
    });
    expect(linkRes.reply).toBe("Texting links to your phone. Text START to +1 620 683 9270.");
    expect(users).toHaveLength(0);

    users.push({ phone_hash: "u_demo00000000000000000000", link_code: "DEM234" });
    const getRes = await handleTextSyncGet(
      new Request("http://localhost/api/text-sync?code=DEM234"),
      db,
    );
    expect(getRes.status).toBe(404);
  });

  it("syncTextedItems acks each item right after insert and stops on failure", async () => {
    const { syncTextedItems } = await import("@/lib/text-sync");
    const ackedIds: string[] = [];
    let ackCalls = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("/api/text-sync?")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "t1",
                kind: "food",
                parsed: { kind: "food", items: [{ name: "chicken rice", quantity: 1 }], protein_grams: 40, calories: 600 },
                created_at: "2026-12-17T12:00:00Z",
              },
              {
                id: "t2",
                kind: "food",
                parsed: { kind: "food", items: [{ name: "eggs", quantity: 2 }], protein_grams: 12 },
                created_at: "2026-12-17T13:00:00Z",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/text-sync/ack") {
        ackCalls += 1;
        const body = JSON.parse(String(init?.body ?? "{}")) as { ids?: string[] };
        if (ackCalls === 2) {
          return new Response(JSON.stringify({ error: "fail" }), { status: 500 });
        }
        ackedIds.push(...(body.ids ?? []));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      const result = await syncTextedItems("local", "ABC234");
      expect(result).toEqual({ syncedCount: 1, invalidCode: false, failed: true });
      expect(ackedIds).toEqual(["t1"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("syncTextedItems module-level lock runs only once for concurrent calls", async () => {
    const { syncTextedItems } = await import("@/lib/text-sync");
    let fetchCount = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/text-sync?")) {
        fetchCount += 1;
        await new Promise((r) => setTimeout(r, 20));
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(null, { status: 404 });
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      const [r1, r2] = await Promise.all([
        syncTextedItems("local", "ABC234"),
        syncTextedItems("local", "ABC234"),
      ]);
      expect(r1).toEqual({ syncedCount: 0, invalidCode: false });
      expect(r2).toEqual({ syncedCount: 0, invalidCode: false });
      expect(fetchCount).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("cloud insert payload for synced workout has only valid workouts table columns", async () => {
    const { addWorkoutRows } = await import("@/lib/tracker-store");
    let insertedPayload: unknown = null;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof init?.body === "string") {
        insertedPayload = JSON.parse(init.body);
      }
      return new Response(JSON.stringify([]), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    try {
      await addWorkoutRows("cloud", [
        {
          exercise_name: "Squat",
          sets: 1,
          reps: 8,
          weight_kg: 50,
          created_at: "2026-12-18T00:00:00Z",
        },
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(Array.isArray(insertedPayload)).toBe(true);
    const firstRow = (insertedPayload as Array<Record<string, unknown>>)[0];
    expect(firstRow).toBeDefined();
    expect(Object.keys(firstRow ?? {}).sort()).toEqual([
      "created_at",
      "exercise_name",
      "reps",
      "sets",
      "weight_kg",
    ]);
  });

  it("UNDO by text voids the last item, TODAY skips voided, and sync removes voided synced item", async () => {
    const { addWorkoutRows, listAllWorkouts } = await import("@/lib/tracker-store");
    const { processSpotterTurn } = await import("@/lib/text-turns");
    const { syncTextedItems } = await import("@/lib/text-sync");
    const ts = "2026-12-18T10:00:00.000Z";

    // Seed an already-logged workout in local store
    await addWorkoutRows("local", [
      { exercise_name: "Bench press", sets: 1, reps: 10, weight_kg: 40, created_at: ts },
    ]);

    const storedTurns: Array<Record<string, unknown>> = [
      {
        id: "t-bench",
        sender_hash: "u_alice",
        direction: "in",
        body: "bench 1x10 40kg",
        parsed: {
          kind: "workout",
          exercise: "Bench press",
          sets: 1,
          reps: 10,
          weight: 40,
          unit: "kg",
        },
        created_at: ts,
        synced_at: ts,
      },
    ];

    const db = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              gte: () => ({
                order: () => ({
                  limit: () => ({
                    gte: async () => ({ data: storedTurns, error: null }),
                    then: (resolve: (v: { data: Array<Record<string, unknown>>; error: null }) => void) =>
                      resolve({ data: storedTurns, error: null }),
                  }),
                }),
              }),
              order: () => ({
                limit: () => ({
                  gte: async () => ({ data: storedTurns, error: null }),
                  then: (resolve: (v: { data: Array<Record<string, unknown>>; error: null }) => void) =>
                    resolve({ data: storedTurns, error: null }),
                }),
              }),
            }),
          }),
        }),
        update: (patch: Record<string, unknown>) => ({
          eq: async (_col: string, id: string) => {
            const target = storedTurns.find((t) => t["id"] === id);
            if (target) Object.assign(target, patch);
            return { error: null };
          },
        }),
        insert: async () => ({ error: null }),
      }),
    } as unknown as Parameters<typeof processSpotterTurn>[0]["db"];

    const undoRes = await processSpotterTurn({
      senderHash: "u_alice",
      text: "UNDO",
      db,
    });
    expect(undoRes.reply).toBe("Removed: Bench press 1x10 @ 40kg.");
    expect((storedTurns[0]?.["parsed"] as { voided?: boolean })?.voided).toBe(true);

    const todayRes = await processSpotterTurn({
      senderHash: "u_alice",
      text: "TODAY",
      db,
    });
    expect(todayRes.reply).not.toContain("Bench press");

    // Sync removes the voided synced item from local store
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/text-sync/ack")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          items: [],
          voided: [
            {
              id: "t-bench",
              kind: "workout",
              parsed: storedTurns[0]?.["parsed"],
              created_at: ts,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    try {
      await syncTextedItems("local", "ABC234");
      const remaining = await listAllWorkouts("local");
      expect(remaining).toHaveLength(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
