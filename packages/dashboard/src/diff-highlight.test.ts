import { describe, expect, it } from "vitest";
import { parseDiff } from "./diff";
import { highlightRows } from "./diff-highlight";

const textOf = (tokens: readonly { readonly text: string }[] | null | undefined): string => tokens?.map((token) => token.text).join("") ?? "";

describe("highlightRows", () => {
  it("keeps each row's text and colors keywords like the editor", () => {
    const rows = parseDiff("@@ -1,2 +1,2 @@\n const a = 1;\n-return a;\n+return \"b\";").rows;
    const highlighted = highlightRows(rows, "src/file.ts");

    expect(highlighted?.map(textOf)).toEqual(["const a = 1;", "return a;", 'return "b";']);
    expect(highlighted?.[0]?.find((token) => token.text === "const")?.style).toMatchObject({ color: "var(--syntax-keyword)" });
    expect(highlighted?.[2]?.find((token) => token.text === '"b"')?.style).toMatchObject({ color: "var(--syntax-string)" });
  });

  it("highlights Luau through its stream parser and leaves gaps empty", () => {
    const rows = parseDiff("@@ -5,1 +5,1 @@\n-local x = 1\n+local x = 2").rows;
    const highlighted = highlightRows(rows, "Shared/Config.luau");

    expect(highlighted?.[0]).toBeNull();
    expect(highlighted?.slice(1).map(textOf)).toEqual(["local x = 1", "local x = 2"]);
    expect(highlighted?.[2]?.find((token) => token.text === "local")?.style).toMatchObject({ color: "var(--syntax-keyword)" });
  });

  it("returns null for files with no known language", () => {
    expect(highlightRows(parseDiff("@@ -1,1 +1,1 @@\n-a\n+b").rows, "notes.txt")).toBeNull();
  });
});
