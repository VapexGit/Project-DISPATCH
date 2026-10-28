import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { type Task, api } from "../api";
import styles from "./PromptBar.module.css";

interface PromptBarProps {
  readonly agents: readonly string[];
  readonly defaultAgent: string;
  readonly onSent: (task: Task) => void;
  readonly focusToken?: number;
}

const maxRows = 12;

export function PromptBar({ agents, defaultAgent, onSent, focusToken = 0 }: PromptBarProps) {
  const [agent, setAgent] = useState(defaultAgent);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setAgent(defaultAgent), [defaultAgent]);

  useEffect(() => {
    if (focusToken > 0) input.current?.focus();
  }, [focusToken]);

  const send = async (): Promise<void> => {
    const text = prompt.trim();
    if (!text || sending) return;
    setSending(true);
    setError(null);
    try {
      const task = await api.createTask(agent, text);
      setPrompt("");
      onSent(task);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSending(false);
    }
  };

  const onSubmit = (event: FormEvent): void => {
    event.preventDefault();
    void send();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  const rows = Math.min(maxRows, Math.max(1, prompt.split("\n").length));

  return (
    <form className={styles.bar} data-agent={agent} onSubmit={onSubmit}>
      <div className={styles.box}>
        <span className={styles.caret}>❯</span>
        <textarea
          ref={input}
          className={styles.input}
          value={prompt}
          rows={rows}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={`Give ${agent} a task. It starts with no context, so name the files and what done looks like.`}
          aria-label="Task prompt"
        />
        <button type="submit" className={styles.send} disabled={sending || !prompt.trim()}>
          {sending ? "…" : "Send"}
        </button>
      </div>
      <div className={styles.meta}>
        <div className={styles.targets} role="radiogroup" aria-label="Send to">
          {agents.map((id) => (
            <label key={id} className={styles.target} data-agent={id}>
              <input type="radio" name="prompt-agent" checked={agent === id} onChange={() => setAgent(id)} />
              <span>{id}</span>
            </label>
          ))}
        </div>
        {error ? <span className={styles.error}>{error}</span> : <span className={styles.hint}>Enter to send · Shift+Enter for a new line</span>}
      </div>
    </form>
  );
}
