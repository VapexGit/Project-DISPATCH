import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileAccessStore } from "./file-access-store.js";

describe("FileAccessStore", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  const folder = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "dispatch-access-"));
    dirs.push(dir);
    return dir;
  };

  it("starts with full access on, then keeps what was written, creating its folder", () => {
    const store = new FileAccessStore(join(folder(), "data", "access.json"));

    expect(store.read()).toEqual({ fullAccess: true, alwaysAllowed: [] });
    store.write({ fullAccess: false, alwaysAllowed: ["command:npm test"] });
    expect(store.read()).toEqual({ fullAccess: false, alwaysAllowed: ["command:npm test"] });
  });

  it("falls back to the default when the file is unreadable", () => {
    const path = join(folder(), "access.json");
    writeFileSync(path, "{ not json");
    expect(new FileAccessStore(path).read()).toEqual({ fullAccess: true, alwaysAllowed: [] });
  });
});
