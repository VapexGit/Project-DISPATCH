import { type ComponentProps, Fragment, memo, useEffect, useRef, useState } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Token } from "../code-highlight";
import { CopyButton } from "./CopyButton";
import styles from "./Markdown.module.css";

type MarkdownNode = NonNullable<ExtraProps["node"]>;

interface Fence {
  readonly code: string;
  readonly language: string | null;
}

interface Highlighted extends Fence {
  readonly lines: readonly (readonly Token[])[] | null;
}

function textOf(node: MarkdownNode | MarkdownNode["children"][number]): string {
  if (node.type === "text") return node.value;
  return "children" in node ? node.children.map(textOf).join("") : "";
}

function fenceOf(node: MarkdownNode | undefined): Fence | null {
  const code = node?.children.find((child) => child.type === "element" && child.tagName === "code");
  if (code?.type !== "element") return null;
  const classes = code.properties.className;
  const language = Array.isArray(classes) ? classes.map(String).find((name) => name.startsWith("language-"))?.slice("language-".length) : undefined;
  return { code: textOf(code), language: language ?? null };
}

function useHighlightedFence(fence: Fence | null): Highlighted["lines"] {
  const [highlighted, setHighlighted] = useState<Highlighted | null>(null);
  const code = fence?.code;
  const language = fence?.language;
  useEffect(() => {
    if (code === undefined || !language) return;
    let active = true;
    void import("../code-highlight").then(({ highlightSnippet }) => {
      if (active) setHighlighted({ code, language, lines: highlightSnippet(code, language) });
    });
    return () => {
      active = false;
    };
  }, [code, language]);
  return highlighted && highlighted.code === code && highlighted.language === language ? highlighted.lines : null;
}

function HighlightedCode({ lines }: { readonly lines: readonly (readonly Token[])[] }) {
  return (
    <code>
      {lines.map((line, row) => (
        <Fragment key={row}>
          {row > 0 && "\n"}
          {line.map((token, index) => (
            <span key={index} style={token.style}>
              {token.text}
            </span>
          ))}
        </Fragment>
      ))}
    </code>
  );
}

function CodeBlock({ children, node }: ComponentProps<"pre"> & ExtraProps) {
  const block = useRef<HTMLPreElement>(null);
  const lines = useHighlightedFence(fenceOf(node));

  return (
    <div className={styles.codeBlock}>
      <pre ref={block}>{lines ? <HighlightedCode lines={lines} /> : children}</pre>
      <CopyButton className={styles.copy} text={() => block.current?.textContent ?? ""} />
    </div>
  );
}

const components: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  pre: CodeBlock,
};

const plugins = [remarkGfm];

export const Markdown = memo(function Markdown({ text }: { readonly text: string }) {
  return (
    <div className={styles.markdown}>
      <ReactMarkdown remarkPlugins={plugins} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
