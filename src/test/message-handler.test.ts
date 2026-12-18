import { beforeEach, describe, expect, it } from "vitest";
import {
  clearSpotterChat,
  defaultMessageHandler,
  getSpotterChatMessages,
  handleSpotterMessage,
} from "@/lib/message-handler";

describe("Spotter message handler", () => {
  beforeEach(() => {
    defaultMessageHandler.reset();
  });

  it("handles incoming messages successfully", () => {
    const res = handleSpotterMessage("chat-1", {
      eventId: "evt-100",
      text: "Bench press 3x10 60kg",
    });

    expect(res.success).toBe(true);
    expect(res.duplicate).toBe(false);
    expect(res.message).toMatchObject({
      eventId: "evt-100",
      chatId: "chat-1",
      text: "Bench press 3x10 60kg",
      sender: "user",
    });

    const messages = getSpotterChatMessages("chat-1");
    expect(messages).toHaveLength(1);
    expect(messages[0]?.eventId).toBe("evt-100");
  });

  it("deduplicates messages with the same eventId within the same chat", () => {
    const firstRes = handleSpotterMessage("chat-1", {
      eventId: "evt-200",
      text: "Squat 4x8 80kg",
    });
    expect(firstRes.success).toBe(true);
    expect(firstRes.duplicate).toBe(false);

    // Send duplicate eventId
    const dupRes = handleSpotterMessage("chat-1", {
      eventId: "evt-200",
      text: "Squat 4x8 80kg (retry)",
    });
    expect(dupRes.success).toBe(false);
    expect(dupRes.duplicate).toBe(true);

    const messages = getSpotterChatMessages("chat-1");
    expect(messages).toHaveLength(1);
    expect(messages[0]?.text).toBe("Squat 4x8 80kg");
  });

  it("isolates chats so the same eventId can exist in different chats", () => {
    const resChatA = handleSpotterMessage("chat-A", {
      eventId: "evt-shared",
      text: "Message in chat A",
    });
    expect(resChatA.success).toBe(true);
    expect(resChatA.duplicate).toBe(false);

    const resChatB = handleSpotterMessage("chat-B", {
      eventId: "evt-shared",
      text: "Message in chat B",
    });
    expect(resChatB.success).toBe(true);
    expect(resChatB.duplicate).toBe(false);

    expect(getSpotterChatMessages("chat-A")).toHaveLength(1);
    expect(getSpotterChatMessages("chat-A")[0]?.text).toBe("Message in chat A");

    expect(getSpotterChatMessages("chat-B")).toHaveLength(1);
    expect(getSpotterChatMessages("chat-B")[0]?.text).toBe("Message in chat B");
  });

  it("clears chat messages correctly", () => {
    handleSpotterMessage("chat-1", { eventId: "evt-300", text: "Workout log" });
    expect(getSpotterChatMessages("chat-1")).toHaveLength(1);

    clearSpotterChat("chat-1");
    expect(getSpotterChatMessages("chat-1")).toHaveLength(0);
  });
});
