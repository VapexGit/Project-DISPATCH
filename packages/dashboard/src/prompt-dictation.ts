import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import { type DictationState, useDictation } from "./dictation";
import type { PromptDraft } from "./drafts";
import type { Transcriber } from "./transcriber";

const fullLevel = 0.08;

function dictationHint(state: DictationState): string | null {
  if (state.phase === "idle") return null;
  if (state.loading !== null && state.loading < 100) return `Loading speech model ${Math.round(state.loading)}%`;
  return state.phase === "recording" ? "Listening… click the mic to stop" : "Finishing…";
}

export function usePromptDictation(
  transcriber: Transcriber,
  input: RefObject<HTMLTextAreaElement | null>,
  prompt: string,
  setPrompt: PromptDraft["setPrompt"],
) {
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
  const dictation = useDictation(transcriber, showDictation, showLevel, saveDictation);
  const recording = dictation.state.phase === "recording";
  const dictating = dictation.state.phase !== "idle";

  const toggleDictation = (base = prompt): void => {
    if (!dictating) dictationBase.current = base;
    dictation.toggle();
  };

  useLayoutEffect(() => {
    if (dictating && input.current) input.current.scrollTop = input.current.scrollHeight;
  }, [dictating, prompt]);

  return { mic, recording, dictating, toggleDictation, state: dictation.state, error: dictation.error, hint: dictationHint(dictation.state) };
}
