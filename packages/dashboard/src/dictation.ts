import { useCallback, useEffect, useRef, useState } from "react";
import type { Transcriber } from "./transcriber";

const sampleRate = 16000;
const previewEveryMs = 500;
const minPreviewSamples = sampleRate;

export type DictationState =
  | { readonly phase: "idle" }
  | { readonly phase: "recording" | "finishing"; readonly loading: number | null };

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
  const previewing = useRef(false);

  useEffect(
    () => () => {
      const active = recorder.current;
      if (!active) return;
      active.ondataavailable = null;
      active.onstop = null;
      active.stop();
      for (const track of active.stream.getTracks()) track.stop();
    },
    [],
  );

  const showLoading = useCallback((loading: number) => {
    setState((current) => (current.phase === "idle" ? current : { ...current, loading }));
  }, []);

  const preview = useCallback(
    async (recording: Blob) => {
      if (previewing.current) return;
      previewing.current = true;
      try {
        const audio = await toSamples(recording);
        if (audio.length < minPreviewSamples) return;
        const text = await transcriber.transcribe(audio, showLoading);
        if (recorder.current?.state === "recording") onText(text);
      } catch (cause) {
        setError(messageOf(cause));
      } finally {
        previewing.current = false;
      }
    },
    [transcriber, showLoading, onText],
  );

  const finish = useCallback(
    async (recording: Blob) => {
      setState((current) => ({ phase: "finishing", loading: current.phase === "idle" ? null : current.loading }));
      try {
        onText(await transcriber.transcribe(await toSamples(recording), showLoading));
        setError(null);
      } catch (cause) {
        setError(messageOf(cause));
      } finally {
        setState({ phase: "idle" });
      }
    },
    [transcriber, showLoading, onText],
  );

  const start = useCallback(async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const started = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const recording = () => new Blob(chunks, { type: started.mimeType });
      started.ondataavailable = (event) => {
        chunks.push(event.data);
        if (started.state === "recording") void preview(recording());
      };
      started.onstop = () => {
        for (const track of stream.getTracks()) track.stop();
        recorder.current = null;
        void finish(recording());
      };
      started.start(previewEveryMs);
      recorder.current = started;
      setState({ phase: "recording", loading: null });
    } catch (cause) {
      setError(`Microphone unavailable: ${messageOf(cause)}`);
    }
  }, [preview, finish]);

  const toggle = useCallback(() => {
    if (state.phase === "idle") void start();
    else if (state.phase === "recording") recorder.current?.stop();
  }, [state.phase, start]);

  return { state, error, toggle };
}
