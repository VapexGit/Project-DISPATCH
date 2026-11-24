import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claudeProjectSlug, moveClaudeProject } from "./claude-projects.js";

describe("claudeProjectSlug", () => {
  it("replaces every character that isn't a letter or digit", () => {
    expect(claudeProjectSlug("C:\\Users\\Alice\\Downloads\\Sample%Project")).toBe("C--Users-Alice-Downloads-Sample-Project");
  });

  it("shortens long paths with a hash the way Claude Code does", () => {
    const path = `C:\\Users\\Alice\\AppData\\Local\\Temp\\dispatch-resume-probe\\long-${"a".repeat(60)}\\second-${"b".repeat(60)}\\third-${"c".repeat(30)}`;
    expect(claudeProjectSlug(path)).toBe(
      `C--Users-Alice-AppData-Local-Temp-dispatch-resume-probe-long-${"a".repeat(60)}-second-${"b".repeat(60)}-third-cccc-jlhgte`,
    );
  });
});

describe("moveClaudeProject", () => {
  let projectsDir: string;
  const from = "C:\\work\\Old Name";
  const to = "C:\\work\\New Name";
  const oldFolder = (): string => join(projectsDir, claudeProjectSlug(from));
  const newFolder = (): string => join(projectsDir, claudeProjectSlug(to));

  beforeEach(() => {
    projectsDir = mkdtempSync(join(tmpdir(), "dispatch-claude-projects-"));
    mkdirSync(join(oldFolder(), "memory"), { recursive: true });
    writeFileSync(join(oldFolder(), "session-1.jsonl"), "old chat");
    writeFileSync(join(oldFolder(), "memory", "MEMORY.md"), "old memory");
  });

  afterEach(() => rmSync(projectsDir, { recursive: true, force: true }));

  it("renames the folder when the new one doesn't exist yet", async () => {
    await moveClaudeProject(projectsDir, from, to);

    expect(existsSync(oldFolder())).toBe(false);
    expect(readFileSync(join(newFolder(), "session-1.jsonl"), "utf8")).toBe("old chat");
    expect(readFileSync(join(newFolder(), "memory", "MEMORY.md"), "utf8")).toBe("old memory");
  });

  it("merges into a folder Claude already made, keeping both sides of a clash", async () => {
    mkdirSync(join(newFolder(), "memory"), { recursive: true });
    writeFileSync(join(newFolder(), "session-2.jsonl"), "new chat");
    writeFileSync(join(newFolder(), "memory", "MEMORY.md"), "new memory");

    await moveClaudeProject(projectsDir, from, to);

    expect(readFileSync(join(newFolder(), "session-1.jsonl"), "utf8")).toBe("old chat");
    expect(readFileSync(join(newFolder(), "session-2.jsonl"), "utf8")).toBe("new chat");
    expect(readFileSync(join(newFolder(), "memory", "MEMORY.md"), "utf8")).toBe("new memory");
    expect(readFileSync(join(oldFolder(), "memory", "MEMORY.md"), "utf8")).toBe("old memory");
    expect(existsSync(join(oldFolder(), "session-1.jsonl"))).toBe(false);
  });

  it("does nothing when Claude never ran in the old folder", async () => {
    await moveClaudeProject(projectsDir, "C:\\work\\Never Used", to);
    expect(existsSync(newFolder())).toBe(false);
  });
});
