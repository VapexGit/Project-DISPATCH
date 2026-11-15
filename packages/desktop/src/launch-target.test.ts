import { describe, expect, it } from "vitest";
import { launchTarget, windowUrl } from "./launch-target.js";

const disk: Readonly<Record<string, boolean>> = {
  "C:\\game": true,
  "C:\\game\\shop.luau": false,
};
const isDirectory = (path: string): boolean | null => disk[path] ?? null;

describe("launch target", () => {
  it("opens a folder passed on the command line", () => {
    expect(launchTarget(["Dispatch.exe", "C:\\game"], 1, "C:\\", isDirectory)).toEqual({ folder: "C:\\game", file: null });
  });

  it("opens a file's folder and the file itself", () => {
    expect(launchTarget(["Dispatch.exe", "C:\\game\\shop.luau"], 1, "C:\\", isDirectory)).toEqual({ folder: "C:\\game", file: "shop.luau" });
  });

  it("skips Electron's own arguments and Chromium switches, and resolves relative paths", () => {
    expect(launchTarget(["electron.exe", ".", "--allow-file-access-from-files", "shop.luau"], 2, "C:\\game", isDirectory)).toEqual({
      folder: "C:\\game",
      file: "shop.luau",
    });
  });

  it("has no target without a path, or when the path doesn't exist", () => {
    expect(launchTarget(["Dispatch.exe"], 1, "C:\\", isDirectory)).toBeNull();
    expect(launchTarget(["Dispatch.exe", "C:\\gone"], 1, "C:\\", isDirectory)).toBeNull();
  });
});

describe("window url", () => {
  const base = "http://127.0.0.1:4100";

  it("asks the dashboard to open the target", () => {
    expect(windowUrl(base, { folder: "C:\\game", file: "shop.luau" }, "C:\\Users\\me", true)).toBe(
      `${base}/?open=C%3A%5Cgame&file=shop.luau`,
    );
    expect(windowUrl(base, { folder: "C:\\game", file: null }, "C:\\Users\\me", false)).toBe(`${base}/?open=C%3A%5Cgame`);
  });

  it("lets the first window continue the last project, and opens the home folder otherwise", () => {
    expect(windowUrl(base, null, "C:\\Users\\me", true)).toBe(`${base}/?home=C%3A%5CUsers%5Cme`);
    expect(windowUrl(base, null, "C:\\Users\\me", false)).toBe(`${base}/?open=C%3A%5CUsers%5Cme`);
  });
});
