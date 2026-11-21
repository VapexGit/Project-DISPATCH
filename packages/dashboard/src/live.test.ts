import { describe, expect, it } from "vitest";
import { activityLabel, applyLive, countUpStep, isAlreadyShown, revealStep, splitDraft, waitedCalls } from "./live";

const message = (phase: "thinking" | "writing" | "tool" | null, delta = "", fresh = false, detail: string | null = null, tokens: number | null = null) => ({
  taskId: "a",
  phase,
  detail,
  delta,
  fresh,
  tokens,
  waitingOn: [],
});

describe("applyLive", () => {
  it("adds up text, starts over on a fresh block, and ends with the turn", () => {
    const started = applyLive(undefined, message("writing", "Hel", true));
    const more = applyLive(started, message("writing", "lo"));
    expect(more).toEqual({ phase: "writing", detail: null, text: "Hello", block: 1, tokens: null, waitingOn: [] });

    const next = applyLive(more, message("tool", "", true, "Bash", 42));
    expect(next).toEqual({ phase: "tool", detail: "Bash", text: "", block: 2, tokens: 42, waitingOn: [] });

    expect(applyLive(next, message(null, "", true))).toBeUndefined();
  });
});

describe("activityLabel", () => {
  it("says what the agent is doing", () => {
    const label = (phase: "thinking" | "writing" | "tool", detail: string | null = null) =>
      activityLabel({ phase, detail, text: "", block: 1, tokens: null, waitingOn: [] });
    expect(activityLabel(undefined)).toBe("Working");
    expect(label("thinking")).toBe("Thinking");
    expect(activityLabel({ phase: "requesting", detail: null, text: "", block: 1, tokens: null, waitingOn: [] })).toBe("Thinking");
    expect(label("writing")).toBe("Writing");
    expect(label("tool", "Bash")).toBe("Running Bash");
    expect(activityLabel({ phase: "retrying", detail: "attempt 2", text: "", block: 1, tokens: null, waitingOn: [] })).toBe("Retrying (attempt 2)");
    expect(activityLabel({ phase: "waiting", detail: "3 agents", text: "", block: 1, tokens: null, waitingOn: [] })).toBe("Waiting for 3 agents");
  });
});

describe("waitedCalls", () => {
  it("finds the call behind each piece of background work, in order, and skips refs it hasn't seen", () => {
    const event = (id: number, kind: "command" | "agent" | "handle" | "output", ref: string, text: string) => ({
      id,
      taskId: "a",
      kind,
      title: null,
      text,
      ref,
      parent: null,
      at: "2026-11-22T00:00:00.000Z",
    });
    const events = [
      event(1, "agent", "b1", "reader"),
      event(2, "handle", "b1", "agent-1"),
      event(3, "command", "s1", "npm run build"),
      event(4, "output", "s1", "Command running in background"),
    ];
    expect(waitedCalls(events, ["s1", "b1", "gone"]).map((call) => call.text)).toEqual(["npm run build", "reader"]);
  });
});

describe("countUpStep", () => {
  it("climbs in small steps, lands exactly on the target, and follows a lower real count down", () => {
    expect(countUpStep(50, 200)).toBe(75);
    expect(countUpStep(199, 200)).toBe(200);
    expect(countUpStep(200, 200)).toBe(200);
    expect(countUpStep(350, 300)).toBe(300);
  });
});

describe("isAlreadyShown", () => {
  it("hides a draft once its message is in the transcript, and not before", () => {
    expect(isAlreadyShown("Hello there\n", "Hello there")).toBe(true);
    expect(isAlreadyShown("Hello", "Hello there")).toBe(false);
    expect(isAlreadyShown("Hello", undefined)).toBe(false);
    expect(isAlreadyShown(`${"a".repeat(50)}b`, `${"a".repeat(50)}…`)).toBe(true);
  });
});

describe("splitDraft", () => {
  it("keeps finished paragraphs apart from the one being written", () => {
    expect(splitDraft("One.\n\nTwo.\n\nThr")).toEqual({ settled: "One.\n\nTwo.", tail: "Thr" });
    expect(splitDraft("Just one line")).toEqual({ settled: "", tail: "Just one line" });
  });

  it("doesn't split inside a code block", () => {
    const text = "Intro\n\n```ts\nconst a = 1;\n\nconst b = 2;";
    expect(splitDraft(text)).toEqual({ settled: "Intro", tail: "```ts\nconst a = 1;\n\nconst b = 2;" });
  });
});

describe("revealStep", () => {
  it("moves faster the further behind it is, and lands exactly on the end", () => {
    expect(revealStep(0, 1000)).toBe(100);
    expect(revealStep(990, 1000)).toBe(992);
    expect(revealStep(999, 1000)).toBe(1000);
    expect(revealStep(1000, 1000)).toBe(1000);
  });
});
