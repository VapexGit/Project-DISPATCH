import { describe, expect, it } from "vitest";
import { TranscriptionQueue } from "./transcription-queue";

interface Job {
  readonly name: string;
  readonly final: boolean;
}

const preview = (name: string): Job => ({ name, final: false });
const final = (name: string): Job => ({ name, final: true });

function harness() {
  const log: string[] = [];
  const finish: (() => void)[] = [];
  const queue = new TranscriptionQueue<Job>({
    run: (job) => {
      log.push(`run ${job.name}`);
      return new Promise((resolve) => finish.push(resolve));
    },
    drop: (job) => log.push(`drop ${job.name}`),
    interrupt: () => log.push("interrupt"),
  });
  const completeOne = async (): Promise<void> => {
    finish.shift()?.();
    await new Promise((resolve) => setTimeout(resolve));
  };
  return { log, queue, completeOne };
}

describe("TranscriptionQueue", () => {
  it("cuts a running preview short the moment its phrase closes", async () => {
    const { log, queue, completeOne } = harness();
    queue.add(preview("p1"));
    queue.add(final("f1"));
    expect(log).toEqual(["run p1", "interrupt"]);
    await completeOne();
    expect(log).toEqual(["run p1", "interrupt", "run f1"]);
  });

  it("never runs a preview of a phrase that has closed", async () => {
    const { log, queue, completeOne } = harness();
    queue.add(final("f1"));
    queue.add(preview("p2"));
    queue.add(final("f2"));
    await completeOne();
    await completeOne();
    expect(log).toEqual(["run f1", "drop p2", "run f2"]);
  });

  it("keeps only the newest preview waiting", async () => {
    const { log, queue, completeOne } = harness();
    queue.add(final("f1"));
    queue.add(preview("p1"));
    queue.add(preview("p2"));
    await completeOne();
    expect(log).toEqual(["run f1", "drop p1", "run p2"]);
  });

  it("runs every final in order, and leaves a running final alone", async () => {
    const { log, queue, completeOne } = harness();
    queue.add(final("f1"));
    queue.add(final("f2"));
    queue.add(final("f3"));
    await completeOne();
    await completeOne();
    expect(log).toEqual(["run f1", "run f2", "run f3"]);
  });

  it("works again after going idle", async () => {
    const { log, queue, completeOne } = harness();
    queue.add(preview("p1"));
    await completeOne();
    queue.add(preview("p2"));
    expect(log).toEqual(["run p1", "run p2"]);
  });

  it("keeps up when transcribing takes longer than speaking, because every preview gives way", async () => {
    const { log, queue, completeOne } = harness();
    for (let phrase = 1; phrase <= 5; phrase++) {
      queue.add(preview(`p${phrase}`));
      queue.add(final(`f${phrase}`));
    }
    for (let step = 0; step < 6; step++) await completeOne();
    const previewsRun = log.filter((line) => line.startsWith("run p"));
    expect(previewsRun).toEqual(["run p1"]);
    expect(log.filter((line) => line.startsWith("run f"))).toEqual(["run f1", "run f2", "run f3", "run f4", "run f5"]);
  });
});
