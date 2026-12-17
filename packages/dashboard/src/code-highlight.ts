import { Language, LanguageSupport, type TagStyle } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { highlightCode, tagHighlighter } from "@lezer/highlight";
import type { CSSProperties } from "react";
import { highlight, languageFor, languageNamed } from "./editor";

export interface Token {
  readonly text: string;
  readonly style: CSSProperties | undefined;
}

type Parser = Language["parser"];

const specStyles: readonly CSSProperties[] = highlight.specs.map(styleOf);

const specHighlighter = tagHighlighter(highlight.specs.map((spec, index) => ({ tag: spec.tag, class: String(index) })));

function styleOf(spec: TagStyle): CSSProperties {
  return Object.fromEntries(Object.entries(spec).filter(([key]) => key !== "tag"));
}

function styleFor(classes: string): CSSProperties | undefined {
  if (!classes) return undefined;
  return Object.assign({}, ...classes.split(" ").map((index) => specStyles[Number(index)]));
}

function parserOf(support: Extension): Parser | null {
  if (support instanceof LanguageSupport) return support.language.parser;
  return support instanceof Language ? support.parser : null;
}

export function parserFor(path: string): Parser | null {
  return parserOf(languageFor(path));
}

export function highlightLines(code: readonly string[], parser: Parser): readonly (readonly Token[])[] {
  const text = code.join("\n");
  let line: Token[] = [];
  const lines = [line];
  highlightCode(
    text,
    parser.parse(text),
    specHighlighter,
    (part, classes) => line.push({ text: part, style: styleFor(classes) }),
    () => {
      line = [];
      lines.push(line);
    },
  );
  return lines;
}

export function highlightSnippet(code: string, language: string): readonly (readonly Token[])[] | null {
  const parser = parserOf(languageNamed(language));
  return parser ? highlightLines(code.split("\n"), parser) : null;
}
