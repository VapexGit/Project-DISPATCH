import { type ChangeEvent, type ClipboardEvent, type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { carriesFiles } from "./attachments";
import type { PromptDraft } from "./drafts";

export function usePromptAttachments(
  draft: PromptDraft,
  input: RefObject<HTMLTextAreaElement | null>,
  setError: (message: string | null) => void,
) {
  const [dropping, setDropping] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);

  const attach = (files: readonly File[]): void => {
    if (files.length > 0) setError(draft.attach(files));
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
