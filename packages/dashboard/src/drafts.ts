import { createContext, type SetStateAction, useContext, useMemo, useSyncExternalStore } from "react";
import { type Attachment, maxAttachments, readAttachment } from "./attachments";
import { z } from "zod";

const draftsKey = "dispatch.drafts";
const draftsSchema = z.record(z.string(), z.string());

export const newChatDraft = "new";

export const DraftsContext = createContext<Map<string, PromptDraft> | null>(null);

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

interface AttachmentRead {
  readonly id: string;
  readonly file: File;
  readonly progress: number;
  readonly error: string | null;
}

interface Draft {
  readonly prompt: string;
  readonly attachments: readonly Attachment[];
  readonly sending: boolean;
  readonly reads: readonly AttachmentRead[];
}

export class PromptDraft {
  private current: Draft;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: DraftStorage, private readonly key: string) {
    this.current = { prompt: readDraft(storage, key), attachments: [], sending: false, reads: [] };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = () => this.current;

  private update(next: Draft): void {
    if (next.prompt !== this.current.prompt) saveDraft(this.storage, this.key, next.prompt);
    this.current = next;
    for (const notify of this.listeners) notify();
  }

  setPrompt = (value: SetStateAction<string>): void => {
    this.update({ ...this.current, prompt: typeof value === "function" ? value(this.current.prompt) : value });
  };

  setAttachments = (change: (files: readonly Attachment[]) => readonly Attachment[]): void => {
    this.update({ ...this.current, attachments: change(this.current.attachments) });
  };

  attach(files: readonly File[]): string | null {
    const room = Math.max(0, maxAttachments - this.current.attachments.length - this.current.reads.length);
    const reads = files.slice(0, room).map((file) => ({ id: crypto.randomUUID(), file, progress: 0, error: null }));
    this.update({ ...this.current, reads: [...this.current.reads, ...reads] });
    for (const read of reads) void this.load(read);
    return files.length > room ? "A message can carry up to " + maxAttachments + " attachments" : null;
  }

  removeRead(id: string): void {
    this.update({ ...this.current, reads: this.current.reads.filter((read) => read.id !== id) });
  }

  retryRead(id: string): void {
    const read = this.current.reads.find((item) => item.id === id && item.error !== null);
    if (!read) return;
    const pending = { ...read, progress: 0, error: null };
    this.update({ ...this.current, reads: this.current.reads.map((item) => item === read ? pending : item) });
    void this.load(pending);
  }

  private async load(initial: AttachmentRead): Promise<void> {
    let current = initial;
    const updateRead = (progress: number, error: string | null): void => {
      if (!this.current.reads.includes(current)) return;
      const next = { ...initial, progress, error };
      this.update({ ...this.current, reads: this.current.reads.map((item) => item === current ? next : item) });
      current = next;
    };
    try {
      const attachment = await readAttachment(initial.file, (progress) => updateRead(progress, null));
      if (!this.current.reads.includes(current)) return;
      this.update({
        ...this.current,
        reads: this.current.reads.filter((item) => item !== current),
        attachments: [...this.current.attachments, attachment],
      });
    } catch (cause) {
      updateRead(current.progress, cause instanceof Error ? cause.message : String(cause));
    }
  }

  async submit(send: (draft: Draft) => Promise<void>): Promise<void> {
    if (this.current.sending || this.current.reads.length > 0) return;
    const submitted = this.current;
    this.update({ ...submitted, prompt: "", attachments: [], sending: true });
    try {
      await send(submitted);
    } catch (error) {
      this.update({
        ...this.current,
        prompt: [submitted.prompt, this.current.prompt].filter(Boolean).join("\n\n"),
        attachments: [...submitted.attachments, ...this.current.attachments],
        sending: false,
      });
      throw error;
    }
    this.update({ ...this.current, sending: false });
  }
}

export function usePromptDraft(key: string) {
  const drafts = useContext(DraftsContext);
  const draft = useMemo(() => {
    const existing = drafts?.get(key);
    if (existing) return existing;
    const created = new PromptDraft(sessionStorage, key);
    drafts?.set(key, created);
    return created;
  }, [drafts, key]);
  const state = useSyncExternalStore(draft.subscribe, draft.snapshot);
  return { draft, ...state };
}
