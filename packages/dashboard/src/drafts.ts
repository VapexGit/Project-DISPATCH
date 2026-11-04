import { z } from "zod";

const draftsKey = "dispatch.drafts";
const draftsSchema = z.record(z.string(), z.string());

export const newChatDraft = "new";

type DraftStorage = Pick<Storage, "getItem" | "setItem">;

function readAll(storage: DraftStorage): Record<string, string> {
  try {
    return draftsSchema.parse(JSON.parse(storage.getItem(draftsKey) ?? "{}"));
  } catch {
    return {};
  }
}

export function readDraft(storage: DraftStorage, key: string): string {
  return readAll(storage)[key] ?? "";
}

export function saveDraft(storage: DraftStorage, key: string, text: string): void {
  const { [key]: _previous, ...others } = readAll(storage);
  storage.setItem(draftsKey, JSON.stringify(text ? { ...others, [key]: text } : others));
}
