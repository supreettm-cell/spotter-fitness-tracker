export interface ChatMessage {
  eventId: string;
  chatId: string;
  text: string;
  sender: string;
  timestamp: number;
}

export interface HandleMessageResult {
  success: boolean;
  duplicate: boolean;
  message?: ChatMessage;
}

export interface WorkoutParsedData {
  exercise_name: string;
  sets: number;
  reps: number;
  weight_kg: number;
}

export interface MealParsedData {
  meal_name: string;
  protein_grams: number;
}

export interface BrainOptions {
  webTestMode?: boolean;
}

export interface IngestTrackRecord {
  eventId: string;
  chatId: string;
  type: "workout" | "meal" | "onboarding" | "unknown";
  mocked: boolean;
  keyConfigured: boolean;
  timestamp: number;
}

export interface BrainResult {
  chatId: string;
  mode: "web-test" | "standard";
  reply: string;
  parsed: {
    type: "workout" | "meal" | "onboarding" | "unknown";
    data?: WorkoutParsedData | MealParsedData;
    raw: string;
  };
  ingest: {
    tracked: boolean;
    mocked: boolean;
    keyConfigured: boolean;
    eventId: string;
  };
  ingestTracked: boolean;
}

const WORKOUT_KEYWORDS =
  /\b(bench|squat|squats|deadlift|press|ohp|row|curl|pull[\s-]?up|lunge|kg|lbs?|sets?|reps?)\b/i;
const MEAL_KEYWORDS =
  /\b(protein|shake|gram|grams|chicken|yogurt|eggs|turkey|tuna|steak|tofu|meal)\b/i;

function parseWorkout(text: string): WorkoutParsedData | null {
  const setsRepsMatch = text.match(/(\d+)\s*(?:x|×|sets?\s*(?:of)?)\s*(\d+)/i);
  const weightMatch = text.match(/(\d+(?:\.\d+)?)\s*(kg|kgs|lbs?|lb)\b/i);

  const sets = setsRepsMatch?.[1] ? Number(setsRepsMatch[1]) : 1;
  const reps = setsRepsMatch?.[2] ? Number(setsRepsMatch[2]) : 1;

  let weightKg = 0;
  if (weightMatch?.[1]) {
    const rawWeight = Number(weightMatch[1]);
    const unit = (weightMatch[2] ?? "kg").toLowerCase();
    weightKg = unit.startsWith("lb") ? Math.round(rawWeight * 0.453592 * 10) / 10 : rawWeight;
  }

  let exercise = text
    .replace(/(\d+)\s*(?:x|×|sets?\s*(?:of)?)\s*(\d+)/gi, "")
    .replace(/@?\s*(\d+(?:\.\d+)?)\s*(kg|kgs|lbs?|lb)\b/gi, "")
    .replace(/\b(at|for|with|logged|did)\b/gi, " ")
    .replace(/[^\w\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!exercise) {
    exercise = "Workout";
  }

  if (!setsRepsMatch && !weightMatch && !WORKOUT_KEYWORDS.test(text)) {
    return null;
  }

  return {
    exercise_name: exercise,
    sets: Math.max(1, sets),
    reps: Math.max(1, reps),
    weight_kg: Math.max(0, weightKg),
  };
}

function parseMeal(text: string): MealParsedData | null {
  const gramsMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:g|grams?)\b/i);
  if (!gramsMatch && !MEAL_KEYWORDS.test(text)) {
    return null;
  }

  const proteinGrams = gramsMatch?.[1] ? Math.round(Number(gramsMatch[1])) : 0;

  let mealName = text
    .replace(/(\d+(?:\.\d+)?)\s*(?:g|grams?)\s*(?:of\s+)?(?:protein\b)?/gi, "")
    .replace(/\b(had|ate|with|of|for|a|an|my)\b/gi, " ")
    .replace(/[^\w\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!mealName) {
    mealName = "Protein meal";
  }

  return {
    meal_name: mealName,
    protein_grams: Math.max(0, proteinGrams),
  };
}

class MessageHandlerStore {
  private chatMessages = new Map<string, ChatMessage[]>();
  private processedEventIds = new Map<string, Set<string>>();
  private ingestEvents: IngestTrackRecord[] = [];

  public processBrain(chatId: string, text: string, options: BrainOptions = {}): BrainResult {
    const normalizedChatId = chatId.trim() || "web-test";
    const trimmedText = text.trim();
    const webTestMode = Boolean(options.webTestMode);
    const eventId = crypto.randomUUID();

    let type: BrainResult["parsed"]["type"] = "unknown";
    let data: WorkoutParsedData | MealParsedData | undefined;
    let reply = "I'm not sure how to log that. Try 'Bench press 3x10 60kg' or '30g protein'.";

    if (/^(start|help|hi|hello|hey)$/i.test(trimmedText)) {
      type = "onboarding";
      reply =
        "Welcome to Spotter! Text your lifts (e.g. 'Bench press 3x10 60kg') or protein (e.g. '30g protein shake') anytime.";
    } else if (WORKOUT_KEYWORDS.test(trimmedText) && !MEAL_KEYWORDS.test(trimmedText)) {
      const workout = parseWorkout(trimmedText);
      if (workout) {
        type = "workout";
        data = workout;
        const weightText = workout.weight_kg > 0 ? ` @ ${workout.weight_kg}kg` : "";
        reply = `Got it! Logged ${workout.sets}x${workout.reps}${weightText} ${workout.exercise_name}.`;
      }
    } else if (MEAL_KEYWORDS.test(trimmedText) || /\b\d+\s*(?:g|grams?)\b/i.test(trimmedText)) {
      const meal = parseMeal(trimmedText);
      if (meal) {
        type = "meal";
        data = meal;
        reply =
          meal.protein_grams > 0
            ? `Logged ${meal.protein_grams}g protein (${meal.meal_name}).`
            : `Logged ${meal.meal_name}.`;
      }
    } else {
      const workout = parseWorkout(trimmedText);
      if (workout) {
        type = "workout";
        data = workout;
        const weightText = workout.weight_kg > 0 ? ` @ ${workout.weight_kg}kg` : "";
        reply = `Got it! Logged ${workout.sets}x${workout.reps}${weightText} ${workout.exercise_name}.`;
      }
    }

    this.handleMessage(normalizedChatId, {
      eventId,
      text: trimmedText,
    });

    const keyConfigured = Boolean(process.env["MS_INGEST_KEY"]?.trim());
    const ingestTracked = webTestMode ? true : keyConfigured;
    const mocked = webTestMode;

    if (ingestTracked) {
      this.ingestEvents.push({
        eventId,
        chatId: normalizedChatId,
        type,
        mocked,
        keyConfigured,
        timestamp: Date.now(),
      });
    }

    return {
      chatId: normalizedChatId,
      mode: webTestMode ? "web-test" : "standard",
      reply,
      parsed: {
        type,
        ...(data ? { data } : {}),
        raw: trimmedText,
      },
      ingest: {
        tracked: ingestTracked,
        mocked,
        keyConfigured,
        eventId,
      },
      ingestTracked,
    };
  }

  public handleMessage(
    chatId: string,
    event: { eventId: string; text: string; sender?: string; timestamp?: number },
  ): HandleMessageResult {
    if (!chatId || !event || !event.eventId) {
      throw new Error("Invalid chatId or eventId");
    }

    if (!this.processedEventIds.has(chatId)) {
      this.processedEventIds.set(chatId, new Set<string>());
    }

    const chatEvents = this.processedEventIds.get(chatId)!;
    if (chatEvents.has(event.eventId)) {
      return { success: false, duplicate: true };
    }

    chatEvents.add(event.eventId);

    const message: ChatMessage = {
      eventId: event.eventId,
      chatId,
      text: event.text,
      sender: event.sender ?? "user",
      timestamp: event.timestamp ?? Date.now(),
    };

    if (!this.chatMessages.has(chatId)) {
      this.chatMessages.set(chatId, []);
    }

    this.chatMessages.get(chatId)!.push(message);

    return { success: true, duplicate: false, message };
  }

  public getMessages(chatId: string): ChatMessage[] {
    return this.chatMessages.get(chatId) ? [...this.chatMessages.get(chatId)!] : [];
  }

  public getIngestEvents(): IngestTrackRecord[] {
    return [...this.ingestEvents];
  }

  public clearChat(chatId: string): void {
    this.chatMessages.delete(chatId);
    this.processedEventIds.delete(chatId);
  }

  public reset(): void {
    this.chatMessages.clear();
    this.processedEventIds.clear();
    this.ingestEvents = [];
  }
}

export const defaultMessageHandler = new MessageHandlerStore();

export function handleSpotterMessage(
  chatId: string,
  event: { eventId: string; text: string; sender?: string; timestamp?: number },
): HandleMessageResult {
  return defaultMessageHandler.handleMessage(chatId, event);
}

export function processSpotterBrain(
  chatId: string,
  text: string,
  options?: BrainOptions,
): BrainResult {
  return defaultMessageHandler.processBrain(chatId, text, options);
}

export function getSpotterChatMessages(chatId: string): ChatMessage[] {
  return defaultMessageHandler.getMessages(chatId);
}

export function getSpotterIngestEvents(): IngestTrackRecord[] {
  return defaultMessageHandler.getIngestEvents();
}

export function clearSpotterChat(chatId: string): void {
  defaultMessageHandler.clearChat(chatId);
}
