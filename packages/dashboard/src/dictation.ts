import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { encodeWav, toBase64 } from "./wav";

const sampleRate = 16000;
const tapChunkSamples = sampleRate / 10;
const speechLevel = 0.01;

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

export type DictationPhase = "idle" | "recording" | "transcribing";

interface Captured {
  readonly chunks: Float32Array[];
  heardSpeech: boolean;
}

interface Recording {
  readonly stream: MediaStream;
  readonly context: AudioContext;
  readonly captured: Captured;
}

export function loudness(chunk: Float32Array): number {
  let sum = 0;
  for (const sample of chunk) sum += sample * sample;
  return chunk.length === 0 ? 0 : Math.sqrt(sum / chunk.length);
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function joined(chunks: readonly Float32Array[]): Float32Array {
  const audio = new Float32Array(chunks.reduce((length, chunk) => length + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    audio.set(chunk, offset);
    offset += chunk.length;
  }
  return audio;
}

async function transcribe(captured: Captured): Promise<string> {
  if (!captured.heardSpeech) return "";
  return api.transcribe(toBase64(encodeWav(joined(captured.chunks), sampleRate)));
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

function closeMicrophone({ stream, context }: { stream: MediaStream; context: AudioContext }): void {
  for (const track of stream.getTracks()) track.stop();
  void context.close();
}

export function useDictation(onText: (text: string) => void, onLevel: (level: number) => void, onTextAfterClose: (text: string) => void) {
  const [phase, setPhase] = useState<DictationPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const recording = useRef<Recording | null>(null);
  const closed = useRef(false);
  const afterClose = useRef(onTextAfterClose);
  afterClose.current = onTextAfterClose;

  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      const active = recording.current;
      recording.current = null;
      if (!active) return;
      closeMicrophone(active);
      transcribe(active.captured).then(
        (text) => text && afterClose.current(text),
        (cause: unknown) => console.warn("Dictation after closing failed", cause),
      );
    };
  }, []);

  const start = useCallback(async () => {
    setError(null);
    const captured: Captured = { chunks: [], heardSpeech: false };
    try {
      const microphone = await openMicrophone((chunk) => {
        const level = loudness(chunk);
        onLevel(level);
        captured.chunks.push(chunk);
        if (level >= speechLevel) captured.heardSpeech = true;
      });
      if (closed.current) return closeMicrophone(microphone);
      recording.current = { ...microphone, captured };
      setPhase("recording");
    } catch (cause) {
      setError(`Microphone unavailable: ${messageOf(cause)}`);
    }
  }, [onLevel]);

  const stop = useCallback(async () => {
    const active = recording.current;
    if (!active) return;
    recording.current = null;
    closeMicrophone(active);
    onLevel(0);
    setPhase("transcribing");
    try {
      const text = await transcribe(active.captured);
      if (text) onText(text);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setPhase("idle");
    }
  }, [onText, onLevel]);

  const toggle = useCallback(() => {
    if (phase === "idle") void start();
    else if (phase === "recording") void stop();
  }, [phase, start, stop]);

  return { phase, error, toggle };
}
