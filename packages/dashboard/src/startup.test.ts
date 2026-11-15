import { describe, expect, it } from "vitest";
import { startupTarget } from "./startup";

describe("startup target", () => {
  it("opens the folder and file the window was launched with", () => {
    expect(startupTarget("?open=C%3A%5Cgame&file=src%2Fshop.luau", null)).toEqual({ folder: "C:\\game", file: "src/shop.luau", onlyIfNoProject: false });
    expect(startupTarget("?open=C%3A%5Cgame", null)).toEqual({ folder: "C:\\game", file: null, onlyIfNoProject: false });
  });

  it("falls back to the home folder only when there is no project to continue", () => {
    expect(startupTarget("?home=C%3A%5CUsers%5Cme", null)).toEqual({ folder: "C:\\Users\\me", file: null, onlyIfNoProject: true });
  });

  it("does nothing once the window has a project of its own, so a reload or a closed project stays put", () => {
    expect(startupTarget("?open=C%3A%5Cgame", "C:\\other")).toBeNull();
    expect(startupTarget("?open=C%3A%5Cgame", "")).toBeNull();
    expect(startupTarget("", null)).toBeNull();
  });
});
