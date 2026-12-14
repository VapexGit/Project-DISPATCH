import { describe, expect, it, vi } from "vitest";
import { PromptDraft, newChatDraft, readDraft, saveDraft } from "./drafts";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("drafts", () => {
  it.each([true, false])("preserves new text and attachments during submission (success %s)", async (success) => {
    const storage = memoryStorage();
    const draft = new PromptDraft(storage, "chat");
    const first = { name: "one", mediaType: "text/plain", data: "MQ==" };
    const second = { ...first, name: "two" };
    draft.setPrompt("first");
    draft.setAttachments(() => [first]);
    const request = draft.submit(async () => {
      if (!success) throw new Error("offline");
    });
    expect(draft.snapshot()).toEqual({ prompt: "", attachments: [], sending: true, reads: [] });
    draft.setPrompt("next");
    draft.setAttachments(() => [second]);
    if (success) await request;
    else await expect(request).rejects.toThrow("offline");
    const prompt = success ? "next" : "first\n\nnext";
    expect(draft.snapshot()).toEqual({ prompt, attachments: success ? [second] : [first, second], sending: false, reads: [] });
    expect(readDraft(storage, "chat")).toBe(prompt);
  });

  it("blocks sending during attachment reads and keeps failures available for retry", async () => {
    const readers: Reader[] = [];
    class Reader {
      result = "data:text/plain;base64,QQ==";
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;

      readAsDataURL(): void {
        readers.push(this);
      }
    }

    vi.stubGlobal("FileReader", Reader);
    try {
      const draft = new PromptDraft(memoryStorage(), "chat");
      const send = vi.fn(async () => {});
      draft.setPrompt("example");
      draft.attach([new File(["A"], "a.txt"), new File(["B"], "b.txt")]);
      await draft.submit(send);
      expect(send).not.toHaveBeenCalled();

      const id = draft.snapshot().reads[0]!.id;
      draft.removeRead(id);
      readers[0]?.onload?.();
      readers[1]?.onerror?.();
      await Promise.resolve();
      expect(draft.snapshot().attachments).toEqual([]);
      expect(draft.snapshot().reads[0]?.error).toBe("Could not read b.txt");
      await draft.submit(send);
      expect(send).not.toHaveBeenCalled();

      draft.retryRead(draft.snapshot().reads[0]!.id);
      readers[2]?.onload?.();
      await Promise.resolve();
      await draft.submit(send);
      expect(send).toHaveBeenCalledWith(expect.objectContaining({
        prompt: "example",
        attachments: [expect.objectContaining({ name: "b.txt" })],
      }));
    } finally {
      vi.unstubAllGlobals();
    }
  });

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
