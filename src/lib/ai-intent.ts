import { z } from "zod";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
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

export async function classifyIntentWithGemini(text: string): Promise<AiIntent> {
  const apiKey = (process.env["GEMINI_API_KEY"] ?? "").trim();
  if (!apiKey) {
    return { intent: "unknown" };
  }

  const model = (process.env["GEMINI_MODEL"] ?? "").trim() || DEFAULT_GEMINI_MODEL;
  const cappedText = text.slice(0, MAX_INPUT_CHARS);
  const start = Date.now();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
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
      console.info("[ai-intent]", { intent: "unknown", latencyMs: Date.now() - start, success: false });
      return { intent: "unknown" };
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof rawJson !== "string") {
      console.info("[ai-intent]", { intent: "unknown", latencyMs: Date.now() - start, success: false });
      return { intent: "unknown" };
    }

    const parsedJson: unknown = JSON.parse(rawJson);
    const validated = AiIntentSchema.safeParse(parsedJson);
    if (!validated.success) {
      console.info("[ai-intent]", { intent: "unknown", latencyMs: Date.now() - start, success: false });
      return { intent: "unknown" };
    }

    console.info("[ai-intent]", {
      intent: validated.data.intent,
      latencyMs: Date.now() - start,
      success: true,
    });
    return validated.data;
  } catch {
    console.info("[ai-intent]", { intent: "unknown", latencyMs: Date.now() - start, success: false });
    return { intent: "unknown" };
  } finally {
    clearTimeout(timer);
  }
}
