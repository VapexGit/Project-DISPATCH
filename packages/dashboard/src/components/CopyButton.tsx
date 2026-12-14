import { useEffect, useRef, useState } from "react";

const copiedMs = 1500;

interface CopyButtonProps {
  readonly text: () => string;
  readonly label?: string;
  readonly className: string | undefined;
}

export function CopyButton({ text, className, label = "Copy" }: CopyButtonProps) {
  const [feedback, setFeedback] = useState<"Copied" | "Copy failed" | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timeout.current), []);

  const report = (message: "Copied" | "Copy failed"): void => {
    clearTimeout(timeout.current);
    setFeedback(message);
    timeout.current = setTimeout(() => setFeedback(null), copiedMs);
  };

  const copy = (): void => {
    void navigator.clipboard.writeText(text()).then(() => report("Copied"), () => report("Copy failed"));
  };

  return (
    <button type="button" className={className} data-copied={feedback !== null} onClick={copy} aria-live="polite">
      {feedback ?? label}
    </button>
  );
}
