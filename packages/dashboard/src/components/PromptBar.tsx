import { type MouseEvent, useEffect, useRef, useState } from "react";
import type { AgentLimits, AgentSkill, ModelChoice } from "../api";
import { type Attachment, attachmentUrl, isInlineImage } from "../attachments";
import type { AppAction } from "../commands";
import { usePromptDraft } from "../drafts";
import { type EditorContext, contextLabel } from "../editor-selection";
import { useWindowKey } from "../keyboard";
import { compactPrompt, weeklyNotice } from "../limits";
import { usePromptAttachments } from "../prompt-attachments";
import { usePromptCommands } from "../prompt-commands";
import { usePromptDictation } from "../prompt-dictation";
import { usePromptSubmission } from "../prompt-submission";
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

export interface PromptBarProps {
  readonly agents: readonly string[];
  readonly defaultAgent: string;
  readonly draftKey: string;
  readonly fixedAgent?: boolean;
  readonly placeholder?: string;
  readonly sendLabel?: string;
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

function isTextField(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  return element.isContentEditable || element.matches("textarea, select, input:not([type=radio]):not([type=checkbox])");
}

export function PromptBar(props: PromptBarProps) {
  const { agents, defaultAgent, draftKey, fixedAgent = false, placeholder, focusToken = 0, transcriber, models, access, limits, contextNotice } = props;
  const { refill = null, editor = null, onNewChat, onStop } = props;
  const [agent, setAgent] = useState(defaultAgent);
  const input = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const message = usePromptDraft(draftKey);
  const { draft: { setPrompt, setAttachments }, prompt, attachments, reads, sending } = message;
  const dictation = usePromptDictation(transcriber, input, prompt, setPrompt);
  const { mic, recording, dictating, toggleDictation } = dictation;
  const submission = usePromptSubmission(props, message, agent, dictating);
  const { choice, usageAgent, setUsageAgent, shareEditor, setShareEditor, ready, send, submit } = submission;
  const { form, filePicker, dropping, onPaste, onFilesPicked } = usePromptAttachments(message.draft, input, submission.setError);
  const notice = submission.error ?? dictation.error;

  useEffect(() => setAgent(defaultAgent), [defaultAgent]);

  useEffect(() => {
    if (focusToken > 0) input.current?.focus();
  }, [focusToken]);

  useEffect(() => {
    if (!refill) return;
    setPrompt((current) => (current.trim() ? `${refill.text}\n\n${current}` : refill.text));
    input.current?.focus();
  }, [refill, setPrompt]);

  useEffect(() => {
    const focusUnlessTyping = (): void => {
      if (!isTextField(document.activeElement)) input.current?.focus();
    };
    focusUnlessTyping();
    window.addEventListener("focus", focusUnlessTyping);
    return () => window.removeEventListener("focus", focusUnlessTyping);
  }, []);

  useWindowKey((event) => {
    if (!onStop || event.key !== "Escape" || composing.current || event.isComposing || event.keyCode === 229) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target !== input.current && isTextField(target)) return;
    event.preventDefault();
    onStop();
  }, Boolean(onStop));

  const focusInput = (event: MouseEvent): void => {
    if (!(event.target instanceof Element && event.target.closest("button"))) input.current?.focus();
  };

  const openModelPicker = (): void => {
    const select = form.current?.querySelector<HTMLSelectElement>('select[aria-label="Model"]');
    select?.focus();
    select?.showPicker();
  };

  const runAction = (action: AppAction): void => {
    if (action !== "compact") setPrompt("");
    if (action === "new") onNewChat?.(agent);
    else if (action === "compact") void send("/compact");
    else if (action === "stop") onStop?.();
    else if (action === "usage") setUsageAgent(agent);
    else if (action === "model") openModelPicker();
    else if (action === "attach") filePicker.current?.click();
    else toggleDictation("");
  };

  const { look, menu, matches, highlighted, setMenuIndex, choose, onKeyDown } =
    usePromptCommands(props, message, submission, input, agent, dictating, runAction);

  const keys = "Enter to send · Shift+Enter for a new line · / for commands";
  const weekly = weeklyNotice(limits[agent], Date.now());
  const menuId = `${draftKey}-commands`;
  const optionId = (index: number): string => `${menuId}-${index}`;

  return (
    <form ref={form} className={styles.bar} data-agent={agent} data-look={look.id} data-dropping={dropping} onSubmit={(event) => {
      if (composing.current) event.preventDefault();
      else submit(event);
    }}>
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
      {(attachments.length > 0 || reads.length > 0) && (
        <div className={styles.attachments}>
          {reads.map(({ id, file, progress, error }) => (
            <div key={id} className={styles.attachmentRead}>
              <span title={file.name}>{file.name}</span>
              {error ? (
                <>
                  <span role="status" className={styles.error}>{error}</span>
                  <button type="button" onClick={() => message.draft.retryRead(id)}>Retry</button>
                </>
              ) : (
                <progress aria-label={'Reading ' + file.name} value={progress} max={100} />
              )}
              <button type="button" aria-label={'Remove ' + file.name} onClick={() => message.draft.removeRead(id)}>×</button>
            </div>
          ))}
          {attachments.map((attachment, index) => (
            <div key={"ready-" + index} className={styles.attachment} data-kind={isInlineImage(attachment) ? "image" : "file"} title={attachment.name}>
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
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; }}
          onKeyDown={(event) => { if (!composing.current) onKeyDown(event); }}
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
          onClick={() => toggleDictation()}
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
          {sending ? "Sending…" : fixedAgent && compactPrompt(prompt) && onStop ? "Queue compaction" :
            props.sendLabel ?? (fixedAgent ? "Send reply" : "Send task")}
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
          <span className={styles.hint}>{dictation.hint ?? (onStop ? `Esc to stop · ${keys}` : keys)}</span>
        )}
      </div>
      {usageAgent && <UsageDrawer agent={usageAgent} onClose={() => setUsageAgent(null)} />}
    </form>
  );
}
