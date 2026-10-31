import { useState } from "react";

const copiedMs = 1500;

interface CopyButtonProps {
  readonly text: () => string;
  readonly className: string | undefined;
}

export function CopyButton({ text, className }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  const copy = (): void => {
    void navigator.clipboard.writeText(text()).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), copiedMs);
    });
  };

  return (
    <button type="button" className={className} data-copied={copied} onClick={copy}>
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
