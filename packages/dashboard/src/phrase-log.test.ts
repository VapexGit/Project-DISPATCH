import { describe, expect, it } from "vitest";
import { PhraseLog } from "./phrase-log";

describe("PhraseLog", () => {
  it("keeps each phrase in its place, whichever finishes first", () => {
    const log = new PhraseLog();
    log.reveal(1, "second phrase");
    log.reveal(0, "first");
    expect(log.text()).toBe("first second phrase");
  });

  it("doesn't shrink live text while a new pass catches up", () => {
    const log = new PhraseLog();
    log.reveal(0, "the quick brown fox");
    expect(log.reveal(0, "the")).toBe(false);
    expect(log.text()).toBe("the quick brown fox");
    expect(log.reveal(0, "the quick brown fox jumps")).toBe(true);
    expect(log.text()).toBe("the quick brown fox jumps");
  });

  it("lets the final text replace what was shown, even when shorter", () => {
    const log = new PhraseLog();
    log.reveal(0, "the quick brown fox um");
    log.settle(0, "The quick brown fox.");
    expect(log.text()).toBe("The quick brown fox.");
  });

  it("drops a phrase that turned out to be nothing", () => {
    const log = new PhraseLog();
    log.reveal(0, "one");
    log.reveal(1, "Thank you.");
    log.settle(1, "");
    log.reveal(2, "three");
    expect(log.text()).toBe("one three");
  });
});
