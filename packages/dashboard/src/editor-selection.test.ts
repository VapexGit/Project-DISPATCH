import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { contextLabel, sameSelection, selectionOf } from "./editor-selection";

const doc = "one\ntwo\nthree\nfour";

function stateWith(anchor: number, head: number): EditorState {
  return EditorState.create({ doc, selection: EditorSelection.single(anchor, head) });
}

describe("editor selection", () => {
  it("is nothing while only the cursor is placed", () => {
    expect(selectionOf(stateWith(5, 5))).toBeNull();
  });

  it("gives the lines and text of a selection, whichever way it was dragged", () => {
    const expected = { startLine: 2, endLine: 3, text: "wo\nthr" };
    expect(selectionOf(stateWith(5, 11))).toEqual(expected);
    expect(selectionOf(stateWith(11, 5))).toEqual(expected);
  });

  it("doesn't count the next line when whole lines are selected up to its start", () => {
    expect(selectionOf(stateWith(4, 14))).toEqual({ startLine: 2, endLine: 3, text: "two\nthree\n" });
  });

  it("labels the chip with the file name and the selected lines", () => {
    expect(contextLabel({ path: "src/shop.luau", selection: null })).toBe("shop.luau");
    expect(contextLabel({ path: "src/shop.luau", selection: { startLine: 4, endLine: 4, text: "x" } })).toBe("shop.luau:4");
    expect(contextLabel({ path: "src/shop.luau", selection: { startLine: 4, endLine: 9, text: "x" } })).toBe("shop.luau:4-9");
  });

  it("compares selections by lines and text", () => {
    expect(sameSelection(null, null)).toBe(true);
    expect(sameSelection(selectionOf(stateWith(5, 11)), selectionOf(stateWith(11, 5)))).toBe(true);
    expect(sameSelection(selectionOf(stateWith(5, 11)), null)).toBe(false);
    expect(sameSelection(selectionOf(stateWith(5, 11)), selectionOf(stateWith(5, 12)))).toBe(false);
  });
});
