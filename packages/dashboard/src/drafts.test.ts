import { describe, expect, it } from "vitest";
import { newChatDraft, readDraft, saveDraft } from "./drafts";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("drafts", () => {
  it("keeps each chat's unsent text apart, and the new-chat text under one key", () => {
    const storage = memoryStorage();
    saveDraft(storage, newChatDraft, "build the shop");
    saveDraft(storage, "session-1", "also fix prices");

    expect(readDraft(storage, newChatDraft)).toBe("build the shop");
    expect(readDraft(storage, "session-1")).toBe("also fix prices");
    expect(readDraft(storage, "session-2")).toBe("");
  });

  it("forgets a draft once it is cleared, and survives unreadable storage", () => {
    const storage = memoryStorage();
    saveDraft(storage, "session-1", "hello");
    saveDraft(storage, "session-1", "");
    expect(storage.values.get("dispatch.drafts")).toBe("{}");

    storage.values.set("dispatch.drafts", "not json");
    expect(readDraft(storage, "session-1")).toBe("");
    saveDraft(storage, "session-1", "again");
    expect(readDraft(storage, "session-1")).toBe("again");
  });
});
