import { useCallback, useEffect, useRef, useState } from "react";
import { SpeechSegmenter, defaultSegmenterOptions } from "./speech-segments";
import type { Transcriber } from "./transcriber";

const sampleRate = defaultSegmenterOptions.sampleRate;
const previewEveryMs = 1500;
const minPreviewSamples = sampleRate / 2;
const tapChunkSamples = sampleRate / 10;

const tapSource = `
class DictationTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(${tapChunkSamples});
    this.filled = 0;
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      for (let index = 0; index < channel.length; index++) {
        this.buffer[this.filled++] = channel[index];
        if (this.filled === this.buffer.length) {
          this.port.postMessage(this.buffer);
          this.buffer = new Float32Array(${tapChunkSamples});
          this.filled = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("dictation-tap", DictationTap);
`;

export type DictationState =
  | { readonly phase: "idle" }
  | { readonly phase: "recording" | "finishing"; readonly loading: number | null };

interface Session {
  readonly stream: MediaStream;
  readonly context: AudioContext;
  readonly segmenter: SpeechSegmenter;
  readonly phrases: string[];
  readonly timer: ReturnType<typeof setInterval>;
  commits: Promise<void>;
  preview: string;
  phrase: number;
  previewing: boolean;
  previewedSamples: number;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

async function openMicrophone(onChunk: (chunk: Float32Array) => void): Promise<{ stream: MediaStream; context: AudioContext }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const context = new AudioContext({ sampleRate });
  const url = URL.createObjectURL(new Blob([tapSource], { type: "text/javascript" }));
  try {
    await context.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const tap = new AudioWorkletNode(context, "dictation-tap");
  tap.port.onmessage = (event: MessageEvent<Float32Array>) => onChunk(event.data);
  const muted = context.createGain();
  muted.gain.value = 0;
  context.createMediaStreamSource(stream).connect(tap).connect(muted).connect(context.destination);
  return { stream, context };
}

function release(session: Session): void {
  clearInterval(session.timer);
  for (const track of session.stream.getTracks()) track.stop();
  void session.context.close();
}

export function useDictation(transcriber: Transcriber, onText: (text: string) => void) {
  const [state, setState] = useState<DictationState>({ phase: "idle" });
  const [error, setError] = useState<string | null>(null);
  const session = useRef<Session | null>(null);

  useEffect(
    () => () => {
      if (session.current) release(session.current);
      session.current = null;
    },
    [],
  );

  const showLoading = useCallback((loading: number) => {
    setState((current) => (current.phase === "idle" ? current : { ...current, loading }));
  }, []);

  const show = useCallback(
    (active: Session) => onText([...active.phrases, active.preview].filter(Boolean).join(" ")),
    [onText],
  );

  const commit = useCallback(
    (active: Session, audio: Float32Array<ArrayBuffer>) => {
      active.phrase++;
      active.previewedSamples = 0;
      active.commits = active.commits.then(async () => {
        try {
          const text = await transcriber.transcribe(audio, showLoading);
          if (text) active.phrases.push(text);
        } catch (cause) {
          setError(messageOf(cause));
        }
        active.preview = "";
        show(active);
      });
    },
    [transcriber, showLoading, show],
  );

  const preview = useCallback(
    async (active: Session) => {
      const samples = active.segmenter.speechSamples();
      if (active.previewing || samples < minPreviewSamples || samples - active.previewedSamples < sampleRate) return;
      const audio = active.segmenter.current();
      if (!audio) return;
      active.previewing = true;
      active.previewedSamples = samples;
      const phrase = active.phrase;
      try {
        const text = await transcriber.transcribe(audio, showLoading);
        if (session.current === active && active.phrase === phrase) {
          active.preview = text;
          show(active);
        }
      } catch (cause) {
        setError(messageOf(cause));
      } finally {
        active.previewing = false;
      }
    },
    [transcriber, showLoading, show],
  );

  const start = useCallback(async () => {
    setError(null);
    try {
      const segmenter = new SpeechSegmenter();
      let active: Session | null = null;
      const { stream, context } = await openMicrophone((chunk) => {
        const phrase = segmenter.push(chunk);
        if (phrase && active) commit(active, phrase);
      });
      active = {
        stream,
        context,
        segmenter,
        phrases: [],
        timer: setInterval(() => active && void preview(active), previewEveryMs),
        commits: Promise.resolve(),
        preview: "",
        phrase: 0,
        previewing: false,
        previewedSamples: 0,
      };
      session.current = active;
      setState({ phase: "recording", loading: null });
    } catch (cause) {
      setError(`Microphone unavailable: ${messageOf(cause)}`);
    }
  }, [commit, preview]);

  const stop = useCallback(async () => {
    const active = session.current;
    if (!active) return;
    session.current = null;
    release(active);
    setState((current) => ({ phase: "finishing", loading: current.phase === "idle" ? null : current.loading }));
    const rest = active.segmenter.take();
    if (rest) commit(active, rest);
    await active.commits;
    active.preview = "";
    show(active);
    setState({ phase: "idle" });
  }, [commit, show]);

  const toggle = useCallback(() => {
    if (state.phase === "idle") void start();
    else if (state.phase === "recording") void stop();
  }, [state.phase, start, stop]);

  return { state, error, toggle };
}
