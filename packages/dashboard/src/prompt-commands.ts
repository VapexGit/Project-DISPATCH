import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import { lookFor } from "./cli";
import { type AppAction, type MenuItem, matchCommands, menuItems, slashQuery } from "./commands";
import type { PromptBarProps } from "./components/PromptBar";
import type { usePromptDraft } from "./drafts";
import type { usePromptSubmission } from "./prompt-submission";

export function usePromptCommands(
  { fixedAgent = false, onStop, onNewChat, skills }: PromptBarProps,
  { prompt, draft: { setPrompt } }: ReturnType<typeof usePromptDraft>,
  { history, send }: ReturnType<typeof usePromptSubmission>,
  input: RefObject<HTMLTextAreaElement | null>,
  agent: string,
  dictating: boolean,
  runAction: (action: AppAction) => void,
) {
  const menu = useRef<HTMLDivElement>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);

  const recall = (event: KeyboardEvent<HTMLTextAreaElement>, text: string | null): void => {
    if (text === null) return;
    event.preventDefault();
    setPrompt(text);
  };

  const look = lookFor(agent);
  const query = dictating || prompt === dismissedAt ? null : slashQuery(prompt);
  const matches = query === null ? [] : matchCommands(query, menuItems({
    inSession: fixedAgent,
    running: onStop !== undefined,
    canStartNew: onNewChat !== undefined,
    skillSigil: look.skillSigil,
    skills: skills?.[agent] ?? [],
  }));
  const highlighted = Math.min(menuIndex, matches.length - 1);

  useEffect(() => {
    menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [highlighted, query]);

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
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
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

  return { look, menu, matches, highlighted, setMenuIndex, choose, onKeyDown };
}
