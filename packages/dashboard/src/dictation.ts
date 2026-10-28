import { useCallback, useEffect, useRef, useState } from "react";
import type { Transcriber } from "./transcriber";

const sampleRate = 16000;

export type DictationState =
  | { readonly phase: "idle" }
  | { readonly phase: "recording" }
  | { readonly phase: "transcribing"; readonly loading: number | null };

async function toSamples(blob: Blob): Promise<Float32Array<ArrayBuffer>> {
  const context = new AudioContext({ sampleRate });
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    return buffer.getChannelData(0).slice();
  } finally {
    void context.close();
  }
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function useDictation(transcriber: Transcriber, onText: (text: string) => void) {
  const [state, setState] = useState<DictationState>({ phase: "idle" });
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);

  useEffect(
    () => () => {
      const active = recorder.current;
      if (!active) return;
      active.onstop = null;
      active.stop();
      for (const track of active.stream.getTracks()) track.stop();
    },
    [],
  );

  const transcribe = useCallback(
    async (recording: Blob) => {
      setState({ phase: "transcribing", loading: null });
      try {
        const text = await transcriber.transcribe(await toSamples(recording), (loading) =>
          setState({ phase: "transcribing", loading }),
        );
        if (text) onText(text);
      } catch (cause) {
        setError(messageOf(cause));
      } finally {
        setState({ phase: "idle" });
      }
    },
    [transcriber, onText],
  );

  const start = useCallback(async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const started = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      started.ondataavailable = (event) => chunks.push(event.data);
      started.onstop = () => {
        for (const track of stream.getTracks()) track.stop();
        recorder.current = null;
        void transcribe(new Blob(chunks, { type: started.mimeType }));
      };
      started.start();
      recorder.current = started;
      setState({ phase: "recording" });
    } catch (cause) {
      setError(`Microphone unavailable: ${messageOf(cause)}`);
    }
  }, [transcribe]);

  const toggle = useCallback(() => {
    if (state.phase === "idle") void start();
    else if (state.phase === "recording") recorder.current?.stop();
  }, [state.phase, start]);

  return { state, error, toggle };
}
