import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type TranscriberReply, type TranscriberRequest, Transcriber } from "./transcriber";

const idleMs = 1000;

class FakeWorker {
  onmessage: ((event: MessageEvent<TranscriberReply>) => void) | null = null;
  readonly requests: TranscriberRequest[] = [];
  terminated = false;

  postMessage(request: TranscriberRequest): void {
    this.requests.push(request);
  }

  terminate(): void {
    this.terminated = true;
  }

  reply(message: TranscriberReply): void {
    this.onmessage?.({ data: message } as MessageEvent<TranscriberReply>);
  }
}

function harness() {
  const workers: FakeWorker[] = [];
  const transcriber = new Transcriber(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  }, idleMs);
  const transcribe = () => transcriber.transcribe(new Float32Array(16), { final: true, onLoading: () => {}, onPartial: () => {} });
  return { workers, transcriber, transcribe };
}

describe("Transcriber", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("frees the speech model once dictation has been idle for the idle time, and loads it again when needed", async () => {
    const { workers, transcribe } = harness();
    const text = transcribe();
    workers[0]?.reply({ type: "result", id: 0, text: "hello" });
    await expect(text).resolves.toBe("hello");
    vi.advanceTimersByTime(idleMs - 1);
    expect(workers[0]?.terminated).toBe(false);
    vi.advanceTimersByTime(1);
    expect(workers[0]?.terminated).toBe(true);
    void transcribe();
    expect(workers).toHaveLength(2);
    expect(workers[1]?.requests).toHaveLength(1);
  });

  it("keeps the model while a transcription is still running", () => {
    const { workers, transcribe } = harness();
    void transcribe();
    vi.advanceTimersByTime(idleMs * 10);
    expect(workers[0]?.terminated).toBe(false);
  });

  it("reuses the loaded model when dictation resumes before the idle time is up", async () => {
    const { workers, transcribe } = harness();
    const first = transcribe();
    workers[0]?.reply({ type: "result", id: 0, text: "one" });
    await first;
    vi.advanceTimersByTime(idleMs - 1);
    const second = transcribe();
    vi.advanceTimersByTime(idleMs);
    expect(workers).toHaveLength(1);
    expect(workers[0]?.terminated).toBe(false);
    workers[0]?.reply({ type: "result", id: 1, text: "two" });
    await expect(second).resolves.toBe("two");
  });

  it("frees a preloaded model that was never used", () => {
    const { workers, transcriber } = harness();
    transcriber.preload();
    vi.advanceTimersByTime(idleMs);
    expect(workers[0]?.terminated).toBe(true);
  });
});
