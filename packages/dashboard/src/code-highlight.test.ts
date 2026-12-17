import { describe, expect, it } from "vitest";
import { highlightSnippet, parserFor } from "./code-highlight";

const colorOf = (lines: ReturnType<typeof highlightSnippet>, text: string): unknown =>
  lines?.flat().find((token) => token.text === text)?.style?.color;

describe("highlightSnippet", () => {
  it("colors a fenced TypeScript block by kind of token", () => {
    const lines = highlightSnippet('import { json } from "./http";\nconst max: Env = vaultOf(2_000);\nenv.VAULT.get(id);', "typescript");

    expect(lines?.map((line) => line.map((token) => token.text).join(""))).toEqual([
      'import { json } from "./http";',
      "const max: Env = vaultOf(2_000);",
      "env.VAULT.get(id);",
    ]);
    expect(colorOf(lines, "import")).toBe("var(--syntax-keyword)");
    expect(colorOf(lines, '"./http"')).toBe("var(--syntax-string)");
    expect(colorOf(lines, "Env")).toBe("var(--syntax-type)");
    expect(colorOf(lines, "vaultOf")).toBe("var(--syntax-function)");
    expect(colorOf(lines, "2_000")).toBe("var(--syntax-constant)");
    expect(colorOf(lines, "get")).toBe("var(--syntax-function)");
  });

  it("colors Luau builtins, Python and shell blocks", () => {
    expect(colorOf(highlightSnippet("local n = 1\nprint(n)", "luau"), "print")).toBe("var(--syntax-function)");
    expect(colorOf(highlightSnippet("def run():\n    return None", "python"), "def")).toBe("var(--syntax-keyword)");
    expect(colorOf(highlightSnippet('echo "hi"', "bash"), '"hi"')).toBe("var(--syntax-string)");
  });

  it("returns null for a language it doesn't know", () => {
    expect(highlightSnippet("whatever", "klingon")).toBeNull();
  });
});

describe("parserFor", () => {
  it("picks a language from the extension or a Dockerfile name", () => {
    expect(parserFor("src/main.py")).not.toBeNull();
    expect(parserFor("C:\\game\\Dockerfile")).not.toBeNull();
    expect(parserFor("notes.txt")).toBeNull();
  });
});
