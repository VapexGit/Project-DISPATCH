export interface TranscriberRequest {
  readonly id: number;
  readonly audio: Float32Array<ArrayBuffer>;
  readonly final: boolean;
}

export type TranscriberReply =
  | { readonly type: "loading"; readonly progress: number }
  | { readonly type: "partial"; readonly id: number; readonly text: string }
  | { readonly type: "result"; readonly id: number; readonly text: string }
  | { readonly type: "cancelled"; readonly id: number }
  | { readonly type: "error"; readonly id: number; readonly message: string };

export interface TranscribeOptions {
  readonly final: boolean;
  readonly onLoading: (progress: number) => void;
  readonly onPartial: (text: string) => void;
}

interface PendingTranscription {
  readonly options: TranscribeOptions;
  readonly resolve: (text: string | null) => void;
  readonly reject: (error: Error) => void;
}

export class Transcriber {
  private worker: Worker | null = null;
  private nextId = 0;
  private readonly pending = new Map<number, PendingTranscription>();

  transcribe(audio: Float32Array<ArrayBuffer>, options: TranscribeOptions): Promise<string | null> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { options, resolve, reject });
      this.start().postMessage({ id, audio, final: options.final } satisfies TranscriberRequest, [audio.buffer]);
    });
  }

  preload(): void {
    this.start();
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const request of this.pending.values()) request.reject(new Error("Speech recognition stopped."));
    this.pending.clear();
  }

  private start(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./transcriber.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<TranscriberReply>) => this.receive(event.data);
    this.worker = worker;
    return worker;
  }

  private receive(reply: TranscriberReply): void {
    if (reply.type === "loading") {
      for (const request of this.pending.values()) request.options.onLoading(reply.progress);
      return;
    }
    const request = this.pending.get(reply.id);
    if (reply.type === "partial") {
      request?.options.onPartial(reply.text);
      return;
    }
    this.pending.delete(reply.id);
    if (reply.type === "result") request?.resolve(reply.text);
    else if (reply.type === "cancelled") request?.resolve(null);
    else request?.reject(new Error(reply.message));
  }
}
