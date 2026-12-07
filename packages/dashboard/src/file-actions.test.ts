import { describe, expect, it } from "vitest";
import { isProjectPath } from "./file-actions";

describe("isProjectPath", () => {
  it("accepts paths relative to the project and rejects absolute ones", () => {
    expect(isProjectPath("src/main.luau")).toBe(true);
    expect(isProjectPath("C:/Users/me/file.ts")).toBe(false);
    expect(isProjectPath("/etc/hosts")).toBe(false);
    expect(isProjectPath("\\\\server\\share")).toBe(false);
    expect(isProjectPath("")).toBe(false);
  });
});
