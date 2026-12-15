import { z } from "zod";
import { SpeechServiceError } from "../domain/errors.js";
import type { SpeechToText } from "../domain/ports.js";

const transcriptionSchema = z.object({ text: z.string() });
const defaultTimeoutMs = 5 * 60_000;

function unreachable(baseUrl: string, cause: unknown): SpeechServiceError {
  if (cause instanceof Error && cause.name === "TimeoutError") return new SpeechServiceError("Whisper Local took too long to transcribe the recording.");
  return new SpeechServiceError(`Whisper Local isn't running at ${baseUrl}. Start its server with: whisper-local --serve`);
}

export class WhisperLocal implements SpeechToText {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs = defaultTimeoutMs,
  ) {}

  async transcribe(wav: Uint8Array): Promise<string> {
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "dictation.wav");
    form.set("model", "whisper-1");
    const response = await fetch(new URL("/v1/audio/transcriptions", this.baseUrl), {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(this.timeoutMs),
    }).catch((cause: unknown) => {
      throw unreachable(this.baseUrl, cause);
    });
    if (!response.ok) throw new SpeechServiceError(`Whisper Local couldn't transcribe the recording (HTTP ${response.status}): ${await response.text()}`);
    const reply = transcriptionSchema.safeParse(await response.json().catch(() => null));
    if (!reply.success) throw new SpeechServiceError("Whisper Local sent a reply without text.");
    return reply.data.text.trim();
  }
}
