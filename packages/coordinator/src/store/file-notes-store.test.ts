import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileNotesStore } from "./file-notes-store.js";

describe("FileNotesStore", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("reads nothing before the file exists, then what was written, creating its folder", () => {
    const dir = mkdtempSync(join(tmpdir(), "dispatch-notes-"));
    dirs.push(dir);
    const store = new FileNotesStore(join(dir, "data", "agent-notes.md"));

    expect(store.read()).toBe("");
    store.write("# Notes\nUpload folders: edit AssistantSettings.");
    expect(store.read()).toBe("# Notes\nUpload folders: edit AssistantSettings.");
  });
});
