import { describe, expect, it } from "vitest";
import { ApiError, type Project } from "./api";
import { openProject, startupTarget } from "./startup";

describe("startup target", () => {
  it("opens the folder and file the window was launched with", () => {
    expect(startupTarget("?open=C%3A%5Cgame&file=src%2Fshop.luau", null)).toEqual({ folder: "C:\\game", file: "src/shop.luau" });
    expect(startupTarget("?open=C%3A%5Cgame", null)).toEqual({ folder: "C:\\game", file: null });
  });

  it("ignores legacy home folder links", () => {
    expect(startupTarget("?home=C%3A%5CUsers%5Cme", null)).toBeNull();
  });

  it("does nothing once the window has a project of its own, so a reload or a closed project stays put", () => {
    expect(startupTarget("?open=C%3A%5Cgame", "C:\\other")).toBeNull();
    expect(startupTarget("?open=C%3A%5Cgame", "")).toBeNull();
    expect(startupTarget("", null)).toBeNull();
  });
});

describe("opening a project", () => {
  const game: Project = { path: "C:\\game", name: "game", lastOpenedAt: "2026-12-15T00:00:00.000Z" };

  function opener(trustedBefore: boolean) {
    const calls: boolean[] = [];
    const open = (_folder: string, trusted: boolean): Promise<Project> => {
      calls.push(trusted);
      return trusted || trustedBefore ? Promise.resolve(game) : Promise.reject(new ApiError("Trust it first", 403));
    };
    return { calls, open };
  }

  it("opens a folder trusted before without asking", async () => {
    const { calls, open } = opener(true);
    const asked: string[] = [];
    expect(await openProject(game.path, open, (folder) => (asked.push(folder), true))).toEqual(game);
    expect(asked).toEqual([]);
    expect(calls).toEqual([false]);
  });

  it("asks before trusting a new folder", async () => {
    const { calls, open } = opener(false);
    expect(await openProject(game.path, open, () => true)).toEqual(game);
    expect(calls).toEqual([false, true]);
  });

  it("opens nothing when trust is declined", async () => {
    const { calls, open } = opener(false);
    expect(await openProject(game.path, open, () => false)).toBeNull();
    expect(calls).toEqual([false]);
  });

  it("passes other errors through without asking", async () => {
    const open = (): Promise<Project> => Promise.reject(new ApiError("missing", 404));
    await expect(openProject(game.path, open, () => true)).rejects.toThrow("missing");
  });
});
