import { z } from "zod";

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash"] as const;
const GEMINI_TIMEOUT_MS = 8_000;
const MAX_INPUT_CHARS = 500;

export const AiIntentSchema = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("workout"),
    exercise: z.string().min(1).max(80),
    sets: z.number().int().min(1).max(50),
    reps: z.number().int().min(1).max(200),
    weight: z.number().min(0).max(2000).nullable().optional(),
    unit: z.enum(["kg", "lb"]).nullable().optional(),
  }),
  z.object({
    intent: z.literal("food"),
    name: z.string().min(1).max(120),
    quantity: z.number().min(0.1).max(100).optional(),
    protein_grams: z.number().min(0).max(500).optional(),
    calories: z.number().min(0).max(10000).optional(),
  }),
  z.object({
    intent: z.literal("query"),
    query: z.enum(["today", "protein", "week", "last"]),
    exercise: z.string().min(1).max(80).optional(),
  }),
  z.object({
    intent: z.literal("plan"),
    goal: z.enum(["full body", "upper lower", "push pull legs"]).optional(),
    days_per_week: z.number().int().min(1).max(7).optional(),
  }),
  z.object({
    intent: z.literal("chat"),
    reply: z.string().min(1).max(300),
  }),
  z.object({
    intent: z.literal("unknown"),
  }),
]);

export type AiIntent = z.infer<typeof AiIntentSchema>;

export interface AiDiagnostics {
  configured: boolean;
  model: string;
  lastStatus: number | null;
  lastError: string | null;
  lastSuccessAt: string | null;
}

const aiState: {
  lastStatus: number | null;
  lastError: string | null;
  lastSuccessAt: string | null;
} = {
  lastStatus: null,
  lastError: null,
  lastSuccessAt: null,
};

export function getAiDiagnostics(): AiDiagnostics {
  const apiKey = (process.env["GEMINI_API_KEY"] ?? "").trim();
  const model = (process.env["GEMINI_MODEL"] ?? "").trim() || DEFAULT_GEMINI_MODEL;
  return {
    configured: Boolean(apiKey),
    model,
    lastStatus: aiState.lastStatus,
    lastError: aiState.lastError,
    lastSuccessAt: aiState.lastSuccessAt,
  };
}

export function stripEmptyFields(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return raw;
  }
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === null || value === "") {
      continue;
    }
    cleaned[key] = value;
  }
  return cleaned;
}

const SYSTEM_PROMPT = `You are Spotter, a friendly, practical gym and nutrition texting buddy for college students (Indian hostel food friendly).
Classify the user's message into strict JSON matching the schema.

Intents:
- "workout": user logged a workout (e.g. "did 3 sets of bench, 10 reps, 40 kilos" -> { intent: "workout", exercise: "bench press", sets: 3, reps: 10, weight: 40, unit: "kg" }).
- "food": user logged food/meal (e.g. "had chicken biryani for lunch, maybe 30g protein" -> { intent: "food", name: "chicken biryani", quantity: 1, protein_grams: 30 }).
- "query": user asks about their logs ("how much protein left" -> { intent: "query", query: "protein" }, "what did I do today" -> { intent: "query", query: "today" }, "this week" -> { intent: "query", query: "week" }, "last squat" -> { intent: "query", query: "last", exercise: "squat" }).
- "plan": user asks for a workout plan or what to train ("workout plan", "what should I train today" -> { intent: "plan", goal: "full body" }).
- "chat": gym or diet question (e.g. "how to hit protein in hostel" -> { intent: "chat", reply: "..." }). Keep reply <= 300 chars, friendly, practical, Indian hostel food friendly.
- "unknown": anything else.`;

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    intent: {
      type: "STRING",
      enum: ["workout", "food", "query", "plan", "chat", "unknown"],
    },
    exercise: { type: "STRING" },
    sets: { type: "INTEGER" },
    reps: { type: "INTEGER" },
    weight: { type: "NUMBER", nullable: true },
    unit: { type: "STRING", enum: ["kg", "lb"], nullable: true },
    name: { type: "STRING" },
    quantity: { type: "NUMBER" },
    protein_grams: { type: "NUMBER" },
    calories: { type: "NUMBER" },
    query: { type: "STRING", enum: ["today", "protein", "week", "last"] },
    goal: { type: "STRING", enum: ["full body", "upper lower", "push pull legs"] },
    days_per_week: { type: "INTEGER" },
    reply: { type: "STRING" },
  },
  required: ["intent"],
};

async function extractErrorStatusWord(response: Response): Promise<string> {
  try {
    const errBody = (await response.json()) as { error?: { status?: unknown } };
    const statusWord = errBody?.error?.status;
    if (typeof statusWord === "string" && statusWord.trim()) {
      return statusWord.trim();
    }
  } catch {
    // ignore non-JSON error body
  }
  return `HTTP_${response.status}`;
}

async function callGeminiOnce(
  model: string,
  apiKey: string,
  cappedText: string,
  signal: AbortSignal,
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; errorWord: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    signal,
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: SYSTEM_PROMPT }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: cappedText }],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
        temperature: 0.2,
      },
    }),
  });

  if (!response.ok) {
    const errorWord = await extractErrorStatusWord(response);
    return { ok: false, status: response.status, errorWord };
  }

  const data: unknown = await response.json();
  return { ok: true, data };
}

export async function classifyIntentWithGemini(text: string): Promise<AiIntent> {
  const apiKey = (process.env["GEMINI_API_KEY"] ?? "").trim();
  if (!apiKey) {
    return { intent: "unknown" };
  }

  const primaryModel = (process.env["GEMINI_MODEL"] ?? "").trim() || DEFAULT_GEMINI_MODEL;
  const modelsToTry = [
    primaryModel,
    ...FALLBACK_MODELS.filter((m) => m !== primaryModel),
  ];

  const cappedText = text.slice(0, MAX_INPUT_CHARS);
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    let responseData: unknown = null;
    for (let i = 0; i < modelsToTry.length; i++) {
      const model = modelsToTry[i]!;
      const result = await callGeminiOnce(model, apiKey, cappedText, controller.signal);
      if (result.ok) {
        aiState.lastStatus = 200;
        aiState.lastError = null;
        responseData = result.data;
        break;
      }

      aiState.lastStatus = result.status;
      aiState.lastError = result.errorWord;
      console.error("[ai-intent]", {
        status: result.status,
        error: result.errorWord,
        latencyMs: Date.now() - start,
        success: false,
      });

      const isNotFound = result.status === 404 || result.errorWord === "NOT_FOUND";
      const isBusy =
        result.status === 503 || result.errorWord === "UNAVAILABLE" || result.status === 429;
      if (isBusy) {
        const retryResult = await callGeminiOnce(
          "gemini-3.6-flash",
          apiKey,
          cappedText,
          controller.signal,
        );
        if (retryResult.ok) {
          aiState.lastStatus = 200;
          aiState.lastError = null;
          responseData = retryResult.data;
          break;
        }
        aiState.lastStatus = retryResult.status;
        aiState.lastError = retryResult.errorWord;
        console.error("[ai-intent]", {
          status: retryResult.status,
          error: retryResult.errorWord,
          latencyMs: Date.now() - start,
          success: false,
        });
        return { intent: "unknown" };
      }
      if (!isNotFound || i === modelsToTry.length - 1) {
        return { intent: "unknown" };
      }
    }

    const candidates = (
      responseData as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      }
    )?.candidates;
    const rawJson = candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof rawJson !== "string") {
      aiState.lastError = "bad_json";
      console.info("[ai-intent]", { intent: "unknown", latencyMs: Date.now() - start, success: false });
      return { intent: "unknown" };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawJson);
    } catch {
      aiState.lastError = "bad_json";
      console.info("[ai-intent]", { intent: "unknown", latencyMs: Date.now() - start, success: false });
      return { intent: "unknown" };
    }

    const sanitized = stripEmptyFields(parsedJson);
    const validated = AiIntentSchema.safeParse(sanitized);
    if (!validated.success) {
      aiState.lastError = "schema_reject";
      console.info("[ai-intent]", { intent: "unknown", latencyMs: Date.now() - start, success: false });
      return { intent: "unknown" };
    }

    aiState.lastSuccessAt = new Date().toISOString();
    console.info("[ai-intent]", {
      intent: validated.data.intent,
      latencyMs: Date.now() - start,
      success: true,
    });
    return validated.data;
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "AbortError";
    aiState.lastStatus = null;
    aiState.lastError = isTimeout ? "timeout" : "bad_json";
    console.info("[ai-intent]", {
      intent: "unknown",
      error: aiState.lastError,
      latencyMs: Date.now() - start,
      success: false,
    });
    return { intent: "unknown" };
  } finally {
    clearTimeout(timer);
  }
}
