import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StallTimer } from "./stall-timer.js";

const limitMs = 1_000;

describe("StallTimer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("fires once when nothing happens for the whole limit", () => {
    const onStall = vi.fn();
    const timer = new StallTimer(limitMs, () => false, onStall);

    vi.advanceTimersByTime(900);
    expect(onStall).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3_000);
    expect(onStall).toHaveBeenCalledTimes(1);
    timer.stop();
  });

  it("counts from the latest activity", () => {
    const onStall = vi.fn();
    const timer = new StallTimer(limitMs, () => false, onStall);

    for (let step = 0; step < 5; step++) {
      vi.advanceTimersByTime(800);
      timer.touch();
    }
    expect(onStall).not.toHaveBeenCalled();
    timer.stop();
  });

  it("ignores time spent paused and gives a full limit afterwards", () => {
    let paused = true;
    const onStall = vi.fn();
    const timer = new StallTimer(limitMs, () => paused, onStall);

    vi.advanceTimersByTime(10_000);
    expect(onStall).not.toHaveBeenCalled();

    paused = false;
    vi.advanceTimersByTime(800);
    expect(onStall).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(onStall).toHaveBeenCalledTimes(1);
    timer.stop();
  });

  it("stays quiet once stopped", () => {
    const onStall = vi.fn();
    new StallTimer(limitMs, () => false, onStall).stop();

    vi.advanceTimersByTime(5_000);
    expect(onStall).not.toHaveBeenCalled();
  });
});
