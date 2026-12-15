import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import { type DictationPhase, useDictation } from "./dictation";
import type { PromptDraft } from "./drafts";

const fullLevel = 0.08;

function dictationHint(phase: DictationPhase): string | null {
  if (phase === "recording") return "Listening… click the mic to stop";
  return phase === "transcribing" ? "Transcribing with Whisper Local…" : null;
}

export function usePromptDictation(input: RefObject<HTMLTextAreaElement | null>, prompt: string, setPrompt: PromptDraft["setPrompt"]) {
  const mic = useRef<HTMLButtonElement>(null);
  const dictationBase = useRef("");

  const saveDictation = useCallback(
    (text: string) => setPrompt([dictationBase.current.trimEnd(), text].filter(Boolean).join(" ")),
    [setPrompt],
  );
  const showDictation = useCallback((text: string) => {
    saveDictation(text);
    input.current?.focus();
  }, [saveDictation]);
  const showLevel = useCallback((level: number) => {
    mic.current?.style.setProperty("--level", String(Math.min(1, level / fullLevel)));
  }, []);
  const dictation = useDictation(showDictation, showLevel, saveDictation);
  const recording = dictation.phase === "recording";
  const dictating = dictation.phase !== "idle";

  const toggleDictation = (base = prompt): void => {
    if (!dictating) dictationBase.current = base;
    dictation.toggle();
  };

  useLayoutEffect(() => {
    if (dictating && input.current) input.current.scrollTop = input.current.scrollHeight;
  }, [dictating, prompt]);

  return { mic, recording, dictating, toggleDictation, phase: dictation.phase, error: dictation.error, hint: dictationHint(dictation.phase) };
}
