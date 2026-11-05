import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RolloutFollower, rolloutSize } from "./rollout-follower.js";

let sessionsDir: string;

afterEach(() => rmSync(sessionsDir, { recursive: true, force: true }));

describe("RolloutFollower", () => {
  it("finds a thread's rollout and delivers every complete line once", async () => {
    sessionsDir = mkdtempSync(join(tmpdir(), "dispatch-sessions-"));
    const dayDir = join(sessionsDir, "2026", "10", "28");
    mkdirSync(dayDir, { recursive: true });
    writeFileSync(join(dayDir, "rollout-2026-10-28T18-09-01-other-thread.jsonl"), "other\n");
    const rollout = join(dayDir, "rollout-2026-10-28T18-09-01-thread-1.jsonl");
    writeFileSync(rollout, "first\r\nsec");

    const lines: string[] = [];
    const follower = new RolloutFollower(sessionsDir, "thread-1", (line) => lines.push(line));
    follower.start();
    await new Promise((resolve) => setTimeout(resolve, 700));
    appendFileSync(rollout, "ond ✓\nthird\n");
    await follower.stop();

    expect(lines).toEqual(["first", "second ✓", "third"]);
  });

  it("catches up on demand, before its next poll", async () => {
    sessionsDir = mkdtempSync(join(tmpdir(), "dispatch-sessions-"));
    const rollout = join(sessionsDir, "rollout-2026-10-28T18-09-01-thread-2.jsonl");
    writeFileSync(rollout, "file change\n");

    const lines: string[] = [];
    const follower = new RolloutFollower(sessionsDir, "thread-2", (line) => lines.push(line));
    follower.start();
    await follower.catchUp();
    expect(lines).toEqual(["file change"]);

    appendFileSync(rollout, "picture\n");
    await follower.catchUp();
    expect(lines).toEqual(["file change", "picture"]);
    await follower.stop();
  });

  it("starts where a resumed session's log ended, so earlier turns aren't read again", async () => {
    sessionsDir = mkdtempSync(join(tmpdir(), "dispatch-sessions-"));
    const rollout = join(sessionsDir, "rollout-2026-10-28T18-09-01-thread-3.jsonl");
    writeFileSync(rollout, "earlier turn ✓\n");
    const lines: string[] = [];
    const startAt = await rolloutSize(sessionsDir, "thread-3");
    const follower = new RolloutFollower(sessionsDir, "thread-3", (line) => lines.push(line), startAt);

    appendFileSync(rollout, "this turn\n");
    await follower.catchUp();

    expect(lines).toEqual(["this turn"]);
    expect(await rolloutSize(sessionsDir, "missing")).toBe(0);
    await follower.stop();
  });
});
