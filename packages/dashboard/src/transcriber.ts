export interface TranscriberRequest {
  readonly id: number;
  readonly audio: Float32Array<ArrayBuffer>;
}

export type TranscriberReply =
  | { readonly type: "loading"; readonly progress: number }
  | { readonly type: "result"; readonly id: number; readonly text: string }
  | { readonly type: "error"; readonly id: number; readonly message: string };

interface PendingTranscription {
  readonly resolve: (text: string) => void;
  readonly reject: (error: Error) => void;
  readonly onLoading: (progress: number) => void;
}

export class Transcriber {
  private worker: Worker | null = null;
  private nextId = 0;
  private readonly pending = new Map<number, PendingTranscription>();

  transcribe(audio: Float32Array<ArrayBuffer>, onLoading: (progress: number) => void): Promise<string> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onLoading });
      this.start().postMessage({ id, audio } satisfies TranscriberRequest, [audio.buffer]);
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
      for (const request of this.pending.values()) request.onLoading(reply.progress);
      return;
    }
    const request = this.pending.get(reply.id);
    this.pending.delete(reply.id);
    if (reply.type === "result") request?.resolve(reply.text);
    else request?.reject(new Error(reply.message));
  }
}
