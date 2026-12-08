import { indentWithTab } from "@codemirror/commands";
import { Compartment, EditorState, Transaction } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { EditorView, basicSetup } from "codemirror";
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type FileContent, api } from "../api";
import { editorTheme, languageFor } from "../editor";
import { type SelectedLines, sameSelection, selectionOf } from "../editor-selection";
import { ago } from "../format";
import { changedRange } from "../text-change";
import type { FileChange } from "./ExplorerView";
import styles from "./EditorViews.module.css";

export interface RevealRequest {
  readonly line: number;
  readonly nonce: number;
}

interface TabMode {
  readonly kind: "tab";
  readonly change: FileChange | undefined;
  readonly now: number;
  readonly chatOpen: boolean;
  readonly onDirtyChange: (path: string, dirty: boolean) => void;
  readonly onSelectionChange: (path: string, selection: SelectedLines | null) => void;
  readonly onToggleChat: () => void;
}

interface InlineMode {
  readonly kind: "inline";
  readonly onOpenInTab: (() => void) | null;
  readonly onClose: () => void;
}

interface FileEditorProps {
  readonly path: string;
  readonly reveal: RevealRequest | undefined;
  readonly mode: TabMode | InlineMode;
}

type Notice =
  | { readonly kind: "saved" }
  | { readonly kind: "changedOnDisk"; readonly agent: string | null }
  | { readonly kind: "conflict" }
  | { readonly kind: "locked"; readonly message: string }
  | { readonly kind: "error"; readonly message: string; readonly retry: "load" | "save" };

export function FileEditor({ path, reveal, mode }: FileEditorProps) {
  const onDirtyChange = mode.kind === "tab" ? mode.onDirtyChange : undefined;
  const onSelectionChange = mode.kind === "tab" ? mode.onSelectionChange : undefined;
  const change = mode.kind === "tab" ? mode.change : undefined;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const saved = useRef("");
  const hash = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const editable = useRef(new Compartment());
  const [file, setFile] = useState<FileContent | null>(null);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, setSaving] = useState(false);
  const savingNow = useRef(false);
  const saveRef = useRef<(force?: boolean) => Promise<void>>(async () => {});
  const reported = useRef<SelectedLines | null>(null);
  const loaded = useRef(false);
  const pendingReveal = useRef<number | null>(null);

  const applyReveal = useCallback(() => {
    const editor = view.current;
    const line = pendingReveal.current;
    if (!editor || line === null || !loaded.current) return;
    pendingReveal.current = null;
    const target = editor.state.doc.line(Math.min(Math.max(line, 1), editor.state.doc.lines));
    editor.dispatch({ selection: { anchor: target.from }, effects: EditorView.scrollIntoView(target.from, { y: "center" }) });
    editor.focus();
  }, []);

  const reportSelection = useCallback(
    (selection: SelectedLines | null) => {
      if (sameSelection(selection, reported.current)) return;
      reported.current = selection;
      onSelectionChange?.(path, selection);
    },
    [onSelectionChange, path],
  );

  const markDirty = useCallback(
    (next: boolean) => {
      if (dirtyRef.current === next) return;
      dirtyRef.current = next;
      setDirty(next);
      onDirtyChange?.(path, next);
    },
    [onDirtyChange, path],
  );

  const replaceDocument = useCallback(
    (content: string, contentHash: string | null) => {
      saved.current = content;
      hash.current = contentHash;
      const editor = view.current;
      const change = editor ? changedRange(editor.state.doc.toString(), content) : null;
      if (editor && change) editor.dispatch({ changes: change, annotations: Transaction.addToHistory.of(false) });
      markDirty(false);
    },
    [markDirty],
  );

  const load = useCallback(
    async (fromAgent: string | null) => {
      try {
        const next = await api.file(path);
        setFile(next);
        const canEdit = !next.binary && !next.truncated;
        view.current?.dispatch({ effects: editable.current.reconfigure(EditorState.readOnly.of(!canEdit)) });
        if (next.content === null) return;
        if (!dirtyRef.current) {
          if (next.content !== saved.current) replaceDocument(next.content, next.hash);
          if (fromAgent) setNotice({ kind: "changedOnDisk", agent: fromAgent });
        } else if (next.hash !== hash.current) {
          setNotice({ kind: "conflict" });
        }
        loaded.current = true;
        applyReveal();
      } catch (cause) {
        setNotice({ kind: "error", message: cause instanceof Error ? cause.message : String(cause), retry: "load" });
      }
    },
    [path, replaceDocument, applyReveal],
  );

  const save = useCallback(
    async (force = false) => {
      const editor = view.current;
      if (!editor || !dirtyRef.current || savingNow.current) return;
      const content = editor.state.doc.toString();
      savingNow.current = true;
      setSaving(true);
      try {
        const result = await api.saveFile(path, content, hash.current, force);
        saved.current = content;
        hash.current = result.hash;
        markDirty(editor.state.doc.toString() !== content);
        setNotice({ kind: "saved" });
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 409) setNotice({ kind: "conflict" });
        else if (cause instanceof ApiError && cause.status === 423) setNotice({ kind: "locked", message: cause.message });
        else setNotice({ kind: "error", message: cause instanceof Error ? cause.message : String(cause), retry: "save" });
      } finally {
        savingNow.current = false;
        setSaving(false);
      }
    },
    [markDirty, path],
  );

  saveRef.current = save;

  useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: "",
        extensions: [
          basicSetup,
          keymap.of([
            indentWithTab,
            {
              key: "Mod-s",
              preventDefault: true,
              run: () => {
                void saveRef.current();
                return true;
              },
            },
          ]),
          languageFor(path),
          editorTheme,
          editable.current.of(EditorState.readOnly.of(true)),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) markDirty(update.state.doc.toString() !== saved.current);
            if (update.docChanged || update.selectionSet) reportSelection(selectionOf(update.state));
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [path, markDirty, reportSelection]);

  useEffect(() => {
    void load(null);
  }, [load]);

  const revealLine = reveal?.line;
  const revealNonce = reveal?.nonce;
  useEffect(() => {
    if (revealLine === undefined || revealNonce === undefined) return;
    pendingReveal.current = revealLine;
    applyReveal();
  }, [revealLine, revealNonce, applyReveal]);

  const changedAt = change?.at;
  const changedBy = change?.agent ?? null;
  const seenChange = useRef(changedAt);
  useEffect(() => {
    if (!changedAt || changedAt === seenChange.current) return;
    seenChange.current = changedAt;
    void load(changedBy);
  }, [changedAt, changedBy, load]);

  useEffect(() => {
    if (notice?.kind !== "saved") return;
    const timer = setTimeout(() => setNotice(null), 1800);
    return () => clearTimeout(timer);
  }, [notice]);

  const reloadFromDisk = (): void => {
    markDirty(false);
    saved.current = "";
    setNotice(null);
    void load(null);
  };

  const segments = path.split("/");
  const readOnly = file !== null && (file.binary || file.truncated);

  const closeInline = (): void => {
    if (mode.kind !== "inline") return;
    if (dirty && !window.confirm(`Discard unsaved changes to ${segments.at(-1)}?`)) return;
    mode.onClose();
  };

  const closeInlineOnEscape = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (mode.kind !== "inline" || event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    closeInline();
  };

  return (
    <div
      className={styles.view}
      data-inline={mode.kind === "inline"}
      onFocus={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) void load(null);
      }}
      onKeyDown={closeInlineOnEscape}
      {...(change ? { "data-agent": change.agent } : {})}
    >
      <header className={styles.toolbar}>
        <span className={styles.breadcrumbs}>
          {segments.map((segment, index) => (
            <span key={`${segment}-${index}`} data-last={index === segments.length - 1}>
              {segment}
            </span>
          ))}
        </span>
        {dirty && <span className={styles.dirtyDot} title="Unsaved changes" />}
        {file?.lockedBy && (
          <span className={styles.chip} title="An agent holds this file's lock. Saving asks you to confirm.">
            Locked by {file.lockedBy.split(":")[0]}
          </span>
        )}
        <span className={styles.grow} />
        {file && (
          <span className={styles.meta}>
            {(file.size / 1024).toFixed(1)} KB{readOnly ? " · read-only" : ""}
          </span>
        )}
        {!readOnly && (
          <button type="button" className={styles.action} onClick={() => void save()} disabled={!dirty || saving}>
            {saving ? "Saving…" : "Save · Ctrl+S"}
          </button>
        )}
        {mode.kind === "tab" ? (
          <button type="button" className={styles.action} aria-pressed={mode.chatOpen} onClick={mode.onToggleChat} title="Chat about this file beside the editor">
            {mode.chatOpen ? "Hide chat" : "Chat"}
          </button>
        ) : (
          <>
            {mode.onOpenInTab && (
              <button type="button" className={styles.action} onClick={mode.onOpenInTab}>
                Open in tab
              </button>
            )}
            <button type="button" className={styles.action} onClick={closeInline}>
              Done
            </button>
          </>
        )}
      </header>

      {mode.kind === "tab" && mode.change && !notice && (
        <div className={styles.banner} data-tone="agent">
          {mode.change.agent} {mode.change.mark === "A" ? "created" : mode.change.mark === "D" ? "deleted" : "changed"} this file{" "}
          {ago(mode.change.at, mode.now)}
        </div>
      )}
      {notice?.kind === "saved" && <div className={styles.banner} data-tone="ok">Saved</div>}
      {notice?.kind === "changedOnDisk" && (
        <div className={styles.banner} data-tone="agent">
          {notice.agent ?? "Someone"} just changed this file. The editor now shows the new version.
        </div>
      )}
      {notice?.kind === "conflict" && (
        <div className={styles.banner} data-tone="error">
          This file changed on disk while you were editing.
          <button type="button" className={styles.inlineAction} onClick={reloadFromDisk}>
            Reload theirs
          </button>
          <button type="button" className={styles.inlineAction} onClick={() => void save(true)}>
            Overwrite with mine
          </button>
        </div>
      )}
      {notice?.kind === "locked" && (
        <div className={styles.banner} data-tone="error">
          {notice.message}. An agent is working on it.
          <button type="button" className={styles.inlineAction} onClick={() => void save(true)}>
            Save anyway
          </button>
        </div>
      )}
      {notice?.kind === "error" && (
        <div className={styles.banner} data-tone="error">
          {notice.message}
          <button type="button" className={styles.inlineAction} onClick={notice.retry === "load" ? reloadFromDisk : () => void save()}>
            Retry
          </button>
        </div>
      )}
      {file?.binary && <div className={styles.empty}>This is a binary file.</div>}
      {file?.truncated && <div className={styles.banner}>Showing the first 1 MB, read-only.</div>}

      <div className={styles.editorHost} ref={host} hidden={file?.binary ?? false} />
    </div>
  );
}
