import { type ChangeEvent, type ClipboardEvent, type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { carriesFiles, maxAttachments, readAttachment } from "./attachments";
import type { PromptDraft } from "./drafts";

export function usePromptAttachments(
  draft: PromptDraft,
  input: RefObject<HTMLTextAreaElement | null>,
  setError: (message: string | null) => void,
) {
  const [dropping, setDropping] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);

  const attach = async (files: readonly File[]): Promise<void> => {
    const room = Math.max(0, maxAttachments - draft.snapshot().attachments.length);
    if (!room) return setError(`A message can carry up to ${maxAttachments} attachments`);
    setError(files.length > room ? `A message can carry up to ${maxAttachments} attachments` : null);
    try {
      const read = await Promise.all(files.slice(0, room).map(readAttachment));
      draft.setAttachments((current) => [...current, ...read]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const attachDropped = useEffectEvent(attach);

  useEffect(() => {
    const chat = form.current?.parentElement;
    if (!chat) return;
    const offerDrop = (event: DragEvent): void => {
      if (!event.dataTransfer || !carriesFiles([...event.dataTransfer.types])) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setDropping(true);
    };
    const leave = (event: DragEvent): void => {
      if (!(event.relatedTarget instanceof Node && chat.contains(event.relatedTarget))) setDropping(false);
    };
    const drop = (event: DragEvent): void => {
      if (!event.dataTransfer || !carriesFiles([...event.dataTransfer.types])) return;
      event.preventDefault();
      setDropping(false);
      void attachDropped([...event.dataTransfer.files]);
      input.current?.focus();
    };
    chat.addEventListener("dragover", offerDrop);
    chat.addEventListener("dragleave", leave);
    chat.addEventListener("drop", drop);
    return () => {
      chat.removeEventListener("dragover", offerDrop);
      chat.removeEventListener("dragleave", leave);
      chat.removeEventListener("drop", drop);
    };
  }, [input]);

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const files = [...event.clipboardData.files];
    if (files.length === 0 || event.clipboardData.getData("text/plain")) return;
    event.preventDefault();
    void attach(files);
  };

  const onFilesPicked = (event: ChangeEvent<HTMLInputElement>): void => {
    void attach([...(event.target.files ?? [])]);
    event.target.value = "";
  };

  return { form, filePicker, dropping, onPaste, onFilesPicked };
}
