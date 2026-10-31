import { describe, expect, it } from "vitest";
import type { LiveMessage } from "../domain/live.js";
import { LiveFeed } from "./live-feed.js";

describe("LiveFeed", () => {
  it("sends only what is new, and keeps the whole text for a page that connects later", () => {
    const feed = new LiveFeed();
    const sent: LiveMessage[] = [];
    feed.subscribe((message) => sent.push(message));

    feed.update("a", { phase: "writing", fresh: true });
    feed.update("a", { phase: "writing", delta: "Hel" });
    feed.update("a", { phase: "writing", delta: "lo" });

    expect(sent.at(-1)).toEqual({ taskId: "a", phase: "writing", detail: null, delta: "lo", fresh: false });
    expect(feed.snapshot()).toEqual([{ taskId: "a", phase: "writing", detail: null, delta: "Hello", fresh: true }]);
  });

  it("starts over on a fresh update and keeps the detail through later ones", () => {
    const feed = new LiveFeed();
    feed.update("a", { phase: "writing", delta: "old", fresh: true });
    feed.update("a", { phase: "tool", detail: "Bash", fresh: true });
    feed.update("a", { phase: "tool" });

    expect(feed.snapshot()).toEqual([{ taskId: "a", phase: "tool", detail: "Bash", delta: "", fresh: true }]);
  });

  it("forgets a task when it clears, and tells listeners", () => {
    const feed = new LiveFeed();
    const sent: LiveMessage[] = [];
    feed.update("a", { phase: "thinking", fresh: true });
    feed.subscribe((message) => sent.push(message));
    feed.clear("a");

    expect(feed.snapshot()).toEqual([]);
    expect(sent).toEqual([{ taskId: "a", phase: null, detail: null, delta: "", fresh: true }]);
  });
});
