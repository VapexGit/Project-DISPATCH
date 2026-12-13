import { type ChangeEvent, type ClipboardEvent, type FormEvent, type KeyboardEvent, type MouseEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type AgentLimits, type AgentSkill, type ModelChoice, defaultModelChoice } from "../api";
import { type Attachment, attachmentUrl, carriesFiles, isInlineImage, maxAttachments, readAttachment } from "../attachments";
import { lookFor } from "../cli";
import { type AppAction, type MenuItem, matchCommands, menuItems, slashQuery } from "../commands";
import { type DictationState, useDictation } from "../dictation";
import { type EditorContext, contextLabel } from "../editor-selection";
import { readDraft, saveDraft } from "../drafts";
import { compactPrompt, isUsageCommand, weeklyNotice } from "../limits";
import { usePromptHistory } from "../prompt-history";
import type { Transcriber } from "../transcriber";
import { FilesIcon, MicIcon, PaperclipIcon } from "./icons";
import { ModelPicker, type ModelSettings } from "./ModelPicker";
import { UsageDrawer } from "./UsageDrawer";
import styles from "./PromptBar.module.css";

export interface AccessSwitch {
  readonly full: boolean;
  readonly disabled: boolean;
  readonly onToggle: () => void;
}

const fullAccessHint =
  "Full access is on: agents can run commands and edit any file without asking. Dispatch desktop tools still require permission. Click to have them ask you first. Turns that start after you switch follow the change.";
const askingHint =
  "Approval mode lets agents read and edit project files. Click to review what full access allows.";

interface PromptBarProps {
  readonly agents: readonly string[];
  readonly defaultAgent: string;
  readonly draftKey: string;
  readonly fixedAgent?: boolean;
  readonly placeholder?: string;
  readonly focusToken?: number;
  readonly transcriber: Transcriber;
  readonly models: ModelSettings;
  readonly access: AccessSwitch;
  readonly limits: Readonly<Record<string, AgentLimits>>;
  readonly contextNotice?: string | null;
  readonly skills?: Readonly<Record<string, readonly AgentSkill[]>>;
  readonly refill?: { readonly text: string } | null;
  readonly editor?: EditorContext | null;
  readonly onNewChat?: (agent: string) => void;
  readonly onStop?: (() => void) | undefined;
  readonly onSubmit: (agent: string, prompt: string, choice: ModelChoice, images: readonly Attachment[], editor: EditorContext | null) => Promise<void>;
}

const minRows = 3;
const noSkills: Readonly<Record<string, readonly AgentSkill[]>> = {};
const fullLevel = 0.08;

function isTextField(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  return element.isContentEditable || element.matches("textarea, select, input:not([type=radio]):not([type=checkbox])");
}

function dictationHint(state: DictationState): string | null {
  if (state.phase === "idle") return null;
  if (state.loading !== null && state.loading < 100) return `Loading speech model ${Math.round(state.loading)}%`;
  return state.phase === "recording" ? "Listening… click the mic to stop" : "Finishing…";
}

export function PromptBar(props: PromptBarProps) {
  const { agents, defaultAgent, draftKey, fixedAgent = false, placeholder, focusToken = 0, transcriber, models, access, limits, contextNotice } = props;
  const { skills = noSkills, refill = null, editor = null, onNewChat, onStop, onSubmit } = props;
  const [agent, setAgent] = useState(defaultAgent);
  const choice = models.choices[agent] ?? defaultModelChoice;
  const [prompt, setPrompt] = useState(() => readDraft(sessionStorage, draftKey));
  const [attachments, setAttachments] = useState<readonly Attachment[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usageAgent, setUsageAgent] = useState<string | null>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [shareEditor, setShareEditor] = useState(true);
  const form = useRef<HTMLFormElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const mic = useRef<HTMLButtonElement>(null);
  const history = usePromptHistory();

  const dictationBase = useRef("");

  const showDictation = useCallback((text: string) => {
    setPrompt([dictationBase.current.trimEnd(), text].filter(Boolean).join(" "));
    input.current?.focus();
  }, []);
  const showLevel = useCallback((level: number) => {
    mic.current?.style.setProperty("--level", String(Math.min(1, level / fullLevel)));
  }, []);
  const keepDictationAfterClose = useCallback(
    (text: string) => saveDraft(sessionStorage, draftKey, [dictationBase.current.trimEnd(), text].filter(Boolean).join(" ")),
    [draftKey],
  );
  const dictation = useDictation(transcriber, showDictation, showLevel, keepDictationAfterClose);
  const recording = dictation.state.phase === "recording";
  const dictating = dictation.state.phase !== "idle";
  const notice = error ?? dictation.error;

  const toggleDictation = (): void => {
    if (!dictating) dictationBase.current = prompt;
    dictation.toggle();
  };

  useLayoutEffect(() => {
    if (dictating && input.current) input.current.scrollTop = input.current.scrollHeight;
  }, [dictating, prompt]);

  useEffect(() => setAgent(defaultAgent), [defaultAgent]);

  useEffect(() => saveDraft(sessionStorage, draftKey, prompt), [draftKey, prompt]);

  useEffect(() => {
    if (focusToken > 0) input.current?.focus();
  }, [focusToken]);

  useEffect(() => {
    if (!refill) return;
    setPrompt((current) => (current.trim() ? `${refill.text}\n\n${current}` : refill.text));
    input.current?.focus();
  }, [refill]);

  useEffect(() => {
    const focusUnlessTyping = (): void => {
      if (!isTextField(document.activeElement)) input.current?.focus();
    };
    focusUnlessTyping();
    window.addEventListener("focus", focusUnlessTyping);
    return () => window.removeEventListener("focus", focusUnlessTyping);
  }, []);

  useEffect(() => {
    if (!onStop) return;
    const stopOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target !== input.current && isTextField(target)) return;
      onStop();
    };
    window.addEventListener("keydown", stopOnEscape);
    return () => window.removeEventListener("keydown", stopOnEscape);
  }, [onStop]);

  const focusInput = (event: MouseEvent): void => {
    if (!(event.target instanceof Element && event.target.closest("button"))) input.current?.focus();
  };

  const attach = async (files: readonly File[]): Promise<void> => {
    const room = maxAttachments - attachments.length;
    setError(files.length > room ? `A message can carry up to ${maxAttachments} attachments` : null);
    try {
      const read = await Promise.all(files.slice(0, room).map(readAttachment));
      setAttachments((current) => [...current, ...read].slice(0, maxAttachments));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const latestAttach = useRef(attach);
  latestAttach.current = attach;

  useEffect(() => {
    const chat = form.current?.parentElement;
    if (!chat) return;
    const offerDrop = (event: DragEvent): void => {
      if (!event.dataTransfer || !carriesFiles([...event.dataTransfer.types])) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setDropping(true);
    };
    const leave = (event: DragEvent): void => {
      if (!(event.relatedTarget instanceof Node && chat.contains(event.relatedTarget))) setDropping(false);
    };
    const drop = (event: DragEvent): void => {
      if (!event.dataTransfer || !carriesFiles([...event.dataTransfer.types])) return;
      event.preventDefault();
      setDropping(false);
      void latestAttach.current([...event.dataTransfer.files]);
      input.current?.focus();
    };
    chat.addEventListener("dragover", offerDrop);
    chat.addEventListener("dragleave", leave);
    chat.addEventListener("drop", drop);
    return () => {
      chat.removeEventListener("dragover", offerDrop);
      chat.removeEventListener("dragleave", leave);
      chat.removeEventListener("drop", drop);
    };
  }, []);

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const files = [...event.clipboardData.files];
    if (files.length === 0 || event.clipboardData.getData("text/plain")) return;
    event.preventDefault();
    void attach(files);
  };

  const onFilesPicked = (event: ChangeEvent<HTMLInputElement>): void => {
    void attach([...(event.target.files ?? [])]);
    event.target.value = "";
  };

  const ready = prompt.trim().length > 0 || attachments.length > 0;

  const send = async (typed = prompt): Promise<void> => {
    const text = typed.trim();
    if ((!text && attachments.length === 0) || sending || dictating) return;
    if (attachments.length === 0 && isUsageCommand(text)) {
      history.add(text);
      setPrompt("");
      setUsageAgent(agent);
      return;
    }
    const compact = attachments.length === 0 ? compactPrompt(text) : null;
    if (compact && !fixedAgent) {
      setError("Open a session to compact it");
      return;
    }
    setSending(true);
    setError(null);
    try {
      await onSubmit(agent, compact ?? text, choice, attachments, compact === null && shareEditor ? editor : null);
      if (text) history.add(text);
      saveDraft(sessionStorage, draftKey, "");
      setPrompt("");
      setAttachments([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSending(false);
    }
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void send();
  };

  const recall = (event: KeyboardEvent<HTMLTextAreaElement>, text: string | null): void => {
    if (text === null) return;
    event.preventDefault();
    setPrompt(text);
  };

  const look = lookFor(agent);
  const query = dictating || prompt === dismissedAt ? null : slashQuery(prompt);
  const items = menuItems({
    inSession: fixedAgent,
    running: onStop !== undefined,
    canStartNew: onNewChat !== undefined,
    skillSigil: look.skillSigil,
    skills: skills[agent] ?? [],
  });
  const matches = query === null ? [] : matchCommands(query, items);
  const highlighted = Math.min(menuIndex, matches.length - 1);

  useEffect(() => {
    menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [highlighted, query]);

  const openModelPicker = (): void => {
    const select = form.current?.querySelector<HTMLSelectElement>('select[aria-label="Model"]');
    select?.focus();
    select?.showPicker();
  };

  const runAction = (action: AppAction): void => {
    setPrompt("");
    if (action === "new") onNewChat?.(agent);
    else if (action === "compact") void send("/compact");
    else if (action === "stop") onStop?.();
    else if (action === "usage") setUsageAgent(agent);
    else if (action === "model") openModelPicker();
    else if (action === "attach") filePicker.current?.click();
    else {
      dictationBase.current = "";
      dictation.toggle();
    }
  };

  const complete = (item: MenuItem): void => {
    setPrompt(item.insert);
    input.current?.focus();
  };

  const choose = (item: MenuItem): void => (item.action ? runAction(item.action) : complete(item));

  const onMenuKey = (event: KeyboardEvent<HTMLTextAreaElement>, item: MenuItem): boolean => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const step = event.key === "ArrowDown" ? 1 : -1;
      setMenuIndex((highlighted + step + matches.length) % matches.length);
    } else if (event.key === "Tab" && !event.shiftKey) {
      complete(item);
    } else if (event.key === "Enter" && !event.shiftKey) {
      choose(item);
    } else if (event.key === "Escape") {
      event.stopPropagation();
      setDismissedAt(prompt);
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    const { selectionStart, selectionEnd, value } = event.currentTarget;
    const item = matches[highlighted];
    if (item && onMenuKey(event, item)) {
      return;
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    } else if (dictating || selectionStart !== selectionEnd) {
      return;
    } else if (event.key === "ArrowUp" && selectionStart === 0) {
      recall(event, history.older(value));
    } else if (event.key === "ArrowDown" && selectionEnd === value.length) {
      recall(event, history.newer());
    }
  };

  const keys = "Enter to send · Shift+Enter for a new line · / for commands";
  const weekly = weeklyNotice(limits[agent], Date.now());
  const menuId = `${draftKey}-commands`;
  const optionId = (index: number): string => `${menuId}-${index}`;

  return (
    <form ref={form} className={styles.bar} data-agent={agent} data-look={look.id} data-dropping={dropping} onSubmit={submit}>
      {matches.length > 0 && (
        <div ref={menu} className={styles.menu} id={menuId} role="listbox" aria-label="Commands">
          {matches.map((item, index) => (
            <div
              key={item.name}
              id={optionId(index)}
              role="option"
              aria-selected={index === highlighted}
              className={styles.menuItem}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setMenuIndex(index)}
              onClick={() => choose(item)}
            >
              <span className={styles.menuName}>{item.insert.trim()}</span>
              {item.hint && <span className={styles.menuHint}>{item.hint}</span>}
              <span className={styles.menuDescription}>{item.description}</span>
              <span className={styles.menuKind}>{item.action ? "dispatch" : "skill"}</span>
            </div>
          ))}
          <div className={styles.menuKeys}>↑↓ to move · Enter to {matches[highlighted]?.action ? "run" : "fill in"} · Tab to fill in · Esc to close</div>
        </div>
      )}
      {attachments.length > 0 && (
        <div className={styles.attachments}>
          {attachments.map((attachment, index) => (
            <div key={index} className={styles.attachment} data-kind={isInlineImage(attachment) ? "image" : "file"} title={attachment.name}>
              {isInlineImage(attachment) ? (
                <img src={attachmentUrl(attachment)} alt={attachment.name} />
              ) : (
                <span className={styles.fileName}>
                  <FilesIcon />
                  <span>{attachment.name}</span>
                </span>
              )}
              <button
                type="button"
                aria-label={`Remove ${attachment.name}`}
                title="Remove"
                onClick={() => setAttachments((current) => current.filter((_, position) => position !== index))}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      {editor && (
        <button
          type="button"
          className={styles.context}
          aria-pressed={shareEditor}
          onClick={() => setShareEditor((share) => !share)}
          title={shareEditor ? `${agent} sees ${editor.path}${editor.selection ? " and the selected lines" : ""}. Click to stop sending it.` : "Not sent. Click to send it again."}
        >
          <FilesIcon />
          <span>{contextLabel(editor)}</span>
          {!shareEditor && <span className={styles.contextOff}>not sent</span>}
        </button>
      )}
      <div className={styles.box} onClick={focusInput}>
        <span className={styles.caret}>{look.caret}</span>
        <textarea
          ref={input}
          className={styles.input}
          value={prompt}
          rows={minRows}
          readOnly={dictating}
          onChange={(event) => {
            setPrompt(event.target.value);
            setMenuIndex(0);
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder={placeholder ?? `Give ${agent} a task. It starts with no context, so name the files and what done looks like.`}
          aria-label="Prompt"
          aria-expanded={matches.length > 0}
          aria-controls={matches.length > 0 ? menuId : undefined}
          aria-activedescendant={matches.length > 0 ? optionId(highlighted) : undefined}
        />
        <input ref={filePicker} type="file" multiple hidden onChange={onFilesPicked} />
        <button
          type="button"
          className={styles.attach}
          onClick={() => filePicker.current?.click()}
          aria-label="Attach files"
          title="Attach files or images, or paste or drop them into the chat"
        >
          <PaperclipIcon />
        </button>
        <button
          ref={mic}
          type="button"
          className={styles.mic}
          data-phase={dictation.state.phase}
          onClick={toggleDictation}
          disabled={dictation.state.phase === "finishing"}
          aria-pressed={recording}
          aria-label={recording ? "Stop dictation" : "Dictate"}
          title={recording ? "Stop and transcribe" : "Dictate with your microphone"}
        >
          <MicIcon />
        </button>
        {onStop && (
          <button type="button" className={styles.stop} onClick={onStop} title="Stop the running turn (Esc)">
            Stop
          </button>
        )}
        <button type="submit" className={styles.send} disabled={sending || dictating || !ready}>
          {sending ? "…" : "Send"}
        </button>
      </div>
      <div className={styles.meta}>
        {fixedAgent ? (
          <span className={styles.hint}>Continues this {agent} session with its full context</span>
        ) : (
          <div className={styles.targets} role="radiogroup" aria-label="Send to">
            {agents.map((id) => (
              <label key={id} className={styles.target} data-agent={id}>
                <input type="radio" name="prompt-agent" checked={agent === id} onChange={() => setAgent(id)} />
                <span>{id}</span>
              </label>
            ))}
          </div>
        )}
        <ModelPicker
          models={models.options[agent]}
          choice={choice}
          onChange={(next) => models.onChange(agent, next)}
        />
        <button
          type="button"
          className={styles.mode}
          data-full={access.full}
          disabled={access.disabled}
          aria-pressed={access.full}
          aria-label="Full access"
          title={access.full ? fullAccessHint : askingHint}
          onClick={access.onToggle}
        >
          <span className={styles.switch} aria-hidden="true" />
          {access.full ? look.mode : look.askingMode}
        </button>
        <span className={styles.grow} />
        {contextNotice && <span className={styles.limit}>{contextNotice}</span>}
        {weekly && <span className={styles.limit} data-tone="warning">{weekly}</span>}
        {dropping ? (
          <span className={styles.hint}>Drop to attach</span>
        ) : notice ? (
          <span className={styles.error}>{notice}</span>
        ) : (
          <span className={styles.hint}>{dictationHint(dictation.state) ?? (onStop ? `Esc to stop · ${keys}` : keys)}</span>
        )}
      </div>
      {usageAgent && <UsageDrawer agent={usageAgent} onClose={() => setUsageAgent(null)} />}
    </form>
  );
}
