import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

const languages: Readonly<Record<string, () => Extension>> = {
  lua: () => StreamLanguage.define(lua),
  luau: () => StreamLanguage.define(lua),
  ts: () => javascript({ typescript: true }),
  tsx: () => javascript({ typescript: true, jsx: true }),
  js: () => javascript(),
  jsx: () => javascript({ jsx: true }),
  mjs: () => javascript(),
  cjs: () => javascript(),
  json: () => json(),
  md: () => markdown(),
  toml: () => StreamLanguage.define(toml),
  yaml: () => StreamLanguage.define(yaml),
  yml: () => StreamLanguage.define(yaml),
};

export function languageFor(path: string): Extension {
  const extension = path.split(".").at(-1)?.toLowerCase() ?? "";
  return languages[extension]?.() ?? [];
}

export const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.modifier], color: "var(--claude)" },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: "var(--ok)" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--ink-faint)", fontStyle: "italic" },
  { tag: [tags.number, tags.bool, tags.atom, tags.null], color: "var(--codex)" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--codex)" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "var(--ink)", fontWeight: "600" },
  { tag: [tags.propertyName, tags.attributeName], color: "var(--ink-dim)" },
  { tag: [tags.operator, tags.punctuation, tags.bracket], color: "var(--ink-dim)" },
  { tag: tags.heading, fontWeight: "700", color: "var(--ink)" },
  { tag: tags.link, textDecoration: "underline" },
  { tag: tags.invalid, color: "var(--fail)" },
]);

export const editorTheme: Extension = [
  EditorView.theme({
    "&": { height: "100%", backgroundColor: "transparent", color: "var(--ink)", fontSize: "0.8rem" },
    ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.65" },
    ".cm-content": { caretColor: "var(--ink)", padding: "10px 0 40px" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--ink)" },
    ".cm-gutters": { backgroundColor: "transparent", color: "var(--ink-faint)", border: "none" },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 14px 0 18px" },
    ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--ink) 5%, transparent)" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--ink)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
      backgroundColor: "color-mix(in srgb, var(--codex) 28%, transparent)",
    },
    ".cm-matchingBracket": { backgroundColor: "color-mix(in srgb, var(--ok) 25%, transparent)", outline: "none" },
    ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--claude) 30%, transparent)" },
    ".cm-panels": { backgroundColor: "var(--panel)", color: "var(--ink)", borderColor: "var(--line)" },
    ".cm-panels input, .cm-panels button": { fontFamily: "var(--mono)" },
    ".cm-tooltip": { backgroundColor: "var(--panel-raised)", border: "1px solid var(--line-strong)" },
    ".cm-foldPlaceholder": { backgroundColor: "var(--panel-raised)", border: "none", color: "var(--ink-dim)" },
  }),
  syntaxHighlighting(highlight),
];
