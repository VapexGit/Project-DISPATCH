export interface SegmenterOptions {
  readonly sampleRate: number;
  readonly pauseMs: number;
  readonly softPauseMs: number;
  readonly softPauseAfterSeconds: number;
  readonly leadInMs: number;
  readonly maxSegmentSeconds: number;
  readonly speechLevel: number;
}

export const defaultSegmenterOptions: SegmenterOptions = {
  sampleRate: 16000,
  pauseMs: 700,
  softPauseMs: 250,
  softPauseAfterSeconds: 8,
  leadInMs: 300,
  maxSegmentSeconds: 20,
  speechLevel: 0.01,
};

export function loudness(chunk: Float32Array): number {
  let sum = 0;
  for (const sample of chunk) sum += sample * sample;
  return chunk.length === 0 ? 0 : Math.sqrt(sum / chunk.length);
}

function join(chunks: readonly Float32Array[], length: number): Float32Array<ArrayBuffer> {
  const audio = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    audio.set(chunk, offset);
    offset += chunk.length;
  }
  return audio;
}

export class SpeechSegmenter {
  private chunks: Float32Array[] = [];
  private length = 0;
  private silentSamples = 0;
  private heardSpeech = false;

  constructor(private readonly options: SegmenterOptions = defaultSegmenterOptions) {}

  push(chunk: Float32Array): Float32Array<ArrayBuffer> | null {
    this.chunks.push(chunk);
    this.length += chunk.length;
    if (loudness(chunk) >= this.options.speechLevel) {
      this.heardSpeech = true;
      this.silentSamples = 0;
    } else {
      this.silentSamples += chunk.length;
    }
    if (!this.heardSpeech) {
      this.keepLeadIn();
      return null;
    }
    const { sampleRate, softPauseAfterSeconds, maxSegmentSeconds } = this.options;
    const pauseMs = this.length >= softPauseAfterSeconds * sampleRate ? this.options.softPauseMs : this.options.pauseMs;
    const paused = this.silentSamples >= (pauseMs / 1000) * sampleRate;
    const tooLong = this.length >= maxSegmentSeconds * sampleRate;
    return paused || tooLong ? this.take() : null;
  }

  speechSamples(): number {
    return this.heardSpeech ? this.length : 0;
  }

  current(): Float32Array<ArrayBuffer> | null {
    return this.heardSpeech ? join(this.chunks, this.length) : null;
  }

  take(): Float32Array<ArrayBuffer> | null {
    const audio = this.current();
    this.chunks = [];
    this.length = 0;
    this.silentSamples = 0;
    this.heardSpeech = false;
    return audio;
  }

  private keepLeadIn(): void {
    const keep = (this.options.leadInMs / 1000) * this.options.sampleRate;
    while (this.chunks.length > 1 && this.length - (this.chunks[0]?.length ?? 0) >= keep) {
      this.length -= this.chunks.shift()?.length ?? 0;
    }
  }
}
