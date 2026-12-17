import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { HighlightStyle, StreamLanguage, type StreamParser, syntaxHighlighting } from "@codemirror/language";
import { c, cpp, csharp, java, kotlin } from "@codemirror/legacy-modes/mode/clike";
import { css, sCSS } from "@codemirror/legacy-modes/mode/css";
import { diff } from "@codemirror/legacy-modes/mode/diff";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { go } from "@codemirror/legacy-modes/mode/go";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { powerShell } from "@codemirror/legacy-modes/mode/powershell";
import { python } from "@codemirror/legacy-modes/mode/python";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { standardSQL } from "@codemirror/legacy-modes/mode/sql";
import { swift } from "@codemirror/legacy-modes/mode/swift";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { html, xml } from "@codemirror/legacy-modes/mode/xml";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

const stream = <State>(parser: StreamParser<State>) => () => StreamLanguage.define(parser);
const typescript = () => javascript({ typescript: true });
const tsx = () => javascript({ typescript: true, jsx: true });
const plainJavascript = () => javascript();
const jsx = () => javascript({ jsx: true });
const luau = stream(lua);
const python3 = stream(python);
const bash = stream(shell);
const pwsh = stream(powerShell);
const cpp17 = stream(cpp);
const cSharp = stream(csharp);
const markup = stream(html);

const languages: Readonly<Record<string, () => Extension>> = {
  lua: luau,
  luau,
  ts: typescript,
  mts: typescript,
  cts: typescript,
  typescript,
  tsx,
  js: plainJavascript,
  javascript: plainJavascript,
  mjs: plainJavascript,
  cjs: plainJavascript,
  jsx,
  json: () => json(),
  jsonc: () => json(),
  md: () => markdown(),
  markdown: () => markdown(),
  toml: stream(toml),
  yaml: stream(yaml),
  yml: stream(yaml),
  py: python3,
  python: python3,
  sh: bash,
  bash,
  zsh: bash,
  shell: bash,
  console: bash,
  ps1: pwsh,
  psm1: pwsh,
  powershell: pwsh,
  pwsh,
  css: stream(css),
  scss: stream(sCSS),
  html: markup,
  htm: markup,
  xml: stream(xml),
  svg: stream(xml),
  rs: stream(rust),
  rust: stream(rust),
  go: stream(go),
  c: stream(c),
  h: stream(c),
  cpp: cpp17,
  cc: cpp17,
  hpp: cpp17,
  cs: cSharp,
  csharp: cSharp,
  java: stream(java),
  kt: stream(kotlin),
  kotlin: stream(kotlin),
  rb: stream(ruby),
  ruby: stream(ruby),
  swift: stream(swift),
  sql: stream(standardSQL),
  diff: stream(diff),
  patch: stream(diff),
  dockerfile: stream(dockerFile),
};

export function languageNamed(name: string): Extension {
  return languages[name.toLowerCase()]?.() ?? [];
}

export function languageFor(path: string): Extension {
  const file = path.split(/[\\/]/).at(-1) ?? "";
  return languageNamed(file.toLowerCase() === "dockerfile" ? file : file.split(".").at(-1) ?? "");
}

export const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.modifier, tags.definitionKeyword, tags.moduleKeyword], color: "var(--syntax-keyword)" },
  { tag: [tags.string, tags.special(tags.string), tags.character, tags.docString], color: "var(--syntax-string)" },
  { tag: [tags.regexp, tags.escape, tags.color, tags.url], color: "var(--syntax-constant)" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment], color: "var(--ink-faint)", fontStyle: "italic" },
  { tag: [tags.number, tags.integer, tags.float, tags.bool, tags.atom, tags.null, tags.self, tags.unit], color: "var(--syntax-constant)" },
  { tag: [tags.typeName, tags.className, tags.namespace, tags.tagName, tags.standard(tags.typeName)], color: "var(--syntax-type)" },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.standard(tags.variableName), tags.macroName, tags.labelName],
    color: "var(--syntax-function)",
  },
  { tag: [tags.propertyName, tags.attributeName, tags.special(tags.variableName)], color: "var(--syntax-property)" },
  { tag: [tags.operator, tags.punctuation, tags.bracket, tags.derefOperator], color: "var(--ink-dim)" },
  { tag: [tags.meta, tags.processingInstruction, tags.annotation], color: "var(--syntax-keyword)" },
  { tag: tags.inserted, color: "var(--ok)" },
  { tag: tags.deleted, color: "var(--fail)" },
  { tag: tags.heading, fontWeight: "700", color: "var(--syntax-keyword)" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.link, color: "var(--syntax-function)", textDecoration: "underline" },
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
