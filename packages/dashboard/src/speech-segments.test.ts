import { describe, expect, it } from "vitest";
import { SpeechSegmenter } from "./speech-segments";

const options = { sampleRate: 10, pauseMs: 1500, softPauseMs: 1500, softPauseAfterSeconds: 5, leadInMs: 500, maxSegmentSeconds: 5, speechLevel: 0.1 };

const speech = () => new Float32Array(10).fill(0.5);
const silence = () => new Float32Array(10);

function feed(segmenter: SpeechSegmenter, chunks: readonly Float32Array[]): (Float32Array | null)[] {
  return chunks.map((chunk) => segmenter.push(chunk));
}

describe("SpeechSegmenter", () => {
  it("ignores silence, keeps a short lead-in, and closes a phrase after a pause", () => {
    const segmenter = new SpeechSegmenter(options);
    const results = feed(segmenter, [silence(), silence(), silence(), speech(), speech(), silence(), silence()]);

    expect(results.slice(0, 6).every((result) => result === null)).toBe(true);
    expect(results[6]?.length).toBe(50);
    expect(segmenter.current()).toBeNull();
  });

  it("closes a long phrase on a short pause, so long speech keeps settling", () => {
    const segmenter = new SpeechSegmenter({ ...options, softPauseMs: 500, softPauseAfterSeconds: 3, maxSegmentSeconds: 20 });
    const early = feed(segmenter, [speech(), silence(), speech()]);
    expect(early.every((result) => result === null)).toBe(true);
    expect(segmenter.push(silence())?.length).toBe(40);
  });

  it("closes a phrase that runs too long without a pause", () => {
    const segmenter = new SpeechSegmenter(options);
    const results = feed(segmenter, Array.from({ length: 5 }, speech));

    expect(results.slice(0, 4).every((result) => result === null)).toBe(true);
    expect(results[4]?.length).toBe(50);
  });

  it("hands over the unfinished phrase on stop, and nothing when only silence was heard", () => {
    const talking = new SpeechSegmenter(options);
    feed(talking, [speech(), speech()]);
    expect(talking.speechSamples()).toBe(20);
    expect(talking.take()?.length).toBe(20);

    const quiet = new SpeechSegmenter(options);
    feed(quiet, [silence(), silence()]);
    expect(quiet.take()).toBeNull();
  });
});
