import {
  type AutomaticSpeechRecognitionPipeline,
  LogitsProcessor,
  LogitsProcessorList,
  type Tensor,
  WhisperTextStreamer,
} from "@huggingface/transformers";

export type LoadRecognizer = () => Promise<AutomaticSpeechRecognitionPipeline>;

const sampleRate = 16000;
const maxTokensPerSecond = 10;
const spareTokens = 24;
const warmUpTokens = 4;
const baseOptions = { language: "english", task: "transcribe", chunk_length_s: 30, stride_length_s: 5 };

export function tokenLimit(samples: number): number {
  return Math.ceil((samples / sampleRate) * maxTokensPerSecond) + spareTokens;
}

class EndWhenInterrupted extends LogitsProcessor {
  constructor(
    private readonly isInterrupted: () => boolean,
    private readonly endToken: number,
  ) {
    super();
  }

  override _call(_inputIds: bigint[][], logits: Tensor): Tensor {
    if (!this.isInterrupted()) return logits;
    const scores = logits.data as Float32Array;
    scores.fill(-Infinity);
    scores[this.endToken] = 0;
    return logits;
  }
}

export class SpeechRecognizer {
  private loaded: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
  private interrupted = false;

  constructor(private readonly load: LoadRecognizer) {}

  ready(): Promise<AutomaticSpeechRecognitionPipeline> {
    this.loaded ??= this.loadAndWarmUp();
    return this.loaded;
  }

  interrupt(): void {
    this.interrupted = true;
  }

  async transcribe(audio: Float32Array<ArrayBuffer>, onPartial: (text: string) => void): Promise<string | null> {
    this.interrupted = false;
    try {
      const recognize = await this.ready();
      if (this.interrupted) return null;
      let heard = "";
      const streamer = new WhisperTextStreamer(recognize.tokenizer as ConstructorParameters<typeof WhisperTextStreamer>[0], {
        skip_prompt: true,
        callback_function: (piece: string) => {
          heard += piece;
          onPartial(heard.trim());
        },
      });
      const processors = new LogitsProcessorList();
      processors.push(new EndWhenInterrupted(() => this.interrupted, recognize.tokenizer.eos_token_id ?? 0));
      const output = await recognize(audio, { ...baseOptions, max_new_tokens: tokenLimit(audio.length), streamer, logits_processor: processors });
      return this.interrupted ? null : output.text.trim();
    } catch (cause) {
      const failed = this.loaded;
      this.loaded = null;
      void failed?.then((recognize) => recognize.dispose()).catch((error: unknown) => console.warn("Speech model cleanup failed", error));
      throw cause;
    }
  }

  private async loadAndWarmUp(): Promise<AutomaticSpeechRecognitionPipeline> {
    const recognize = await this.load();
    await recognize(new Float32Array(sampleRate), { ...baseOptions, max_new_tokens: warmUpTokens });
    return recognize;
  }
}
