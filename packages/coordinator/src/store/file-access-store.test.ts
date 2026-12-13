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

  it("starts in approval mode and persists an explicit opt-in", () => {
    const store = new FileAccessStore(join(folder(), "data", "access.json"));

    expect(store.read()).toEqual({ fullAccess: false, alwaysAllowed: [] });
    store.write({ fullAccess: true, alwaysAllowed: ["command:npm test"] });
    expect(store.read()).toEqual({ fullAccess: true, alwaysAllowed: ["command:npm test"] });
  });

  it.each(["{ not json", '{"fullAccess":true}', '{"alwaysAllowed":["command:npm test"]}'])("rejects damaged settings %s", (contents) => {
    const path = join(folder(), "access.json");
    writeFileSync(path, contents);
    expect(new FileAccessStore(path).read()).toEqual({ fullAccess: false, alwaysAllowed: [] });
  });

  it("uses approval mode when the settings path cannot be read as a file", () => {
    expect(new FileAccessStore(folder()).read()).toEqual({ fullAccess: false, alwaysAllowed: [] });
  });
});
