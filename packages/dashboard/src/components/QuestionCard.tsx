import { useState } from "react";
import { type TaskEvent, api } from "../api";
import { type Answers, type Question, answersOf, questionsOf } from "../questions";
import styles from "./QuestionCard.module.css";

interface Draft {
  readonly picked: readonly string[];
  readonly writing: boolean;
  readonly own: string;
}

const emptyDraft: Draft = { picked: [], writing: false, own: "" };

function answerOf(draft: Draft): string[] {
  const own = draft.own.trim();
  return draft.writing && own ? [...draft.picked, own] : [...draft.picked];
}

function pick(question: Question, draft: Draft, label: string): Draft {
  if (!question.multiSelect) return { ...draft, picked: [label], writing: false };
  const picked = draft.picked.includes(label) ? draft.picked.filter((item) => item !== label) : [...draft.picked, label];
  return { ...draft, picked };
}

function writeOwn(question: Question, draft: Draft): Draft {
  if (!question.multiSelect) return { ...draft, picked: [], writing: true };
  return { ...draft, writing: !draft.writing };
}

interface QuestionCardProps {
  readonly event: TaskEvent;
  readonly replies: readonly TaskEvent[];
  readonly running: boolean;
}

function startingDraft(question: Question): Draft {
  return question.options.length === 0 ? { ...emptyDraft, writing: true } : emptyDraft;
}

function heading(askedOf: string | null, answeredBy: string | null, open: boolean, answered: boolean): string {
  if (open) return askedOf ? `Asked ${askedOf} · waiting for an answer` : "Waiting for your answer";
  if (answered) return answeredBy ? `${answeredBy} answered` : "You answered";
  return "Not answered";
}

export function QuestionCard({ event, replies, running }: QuestionCardProps) {
  const questions = questionsOf(event);
  const [drafts, setDrafts] = useState<Draft[]>(() => questions.map(startingDraft));
  const [sent, setSent] = useState<Answers | null>(null);
  const [error, setError] = useState<string | null>(null);

  const answerEvent = replies.find((reply) => reply.kind === "answer");
  const withdrawn = replies.find((reply) => reply.kind === "error");
  const answers = answerEvent ? answersOf(answerEvent) : sent;
  const open = running && !answers && !withdrawn;
  const draftAnswers = drafts.map(answerOf);
  const ready = draftAnswers.every((answer) => answer.length > 0);

  const update = (index: number, change: (draft: Draft) => Draft): void =>
    setDrafts((current) => current.map((draft, at) => (at === index ? change(draft) : draft)));

  const submit = async (): Promise<void> => {
    if (!ready || !event.ref) return;
    setError(null);
    setSent(draftAnswers);
    try {
      await api.answerQuestion(event.ref, draftAnswers);
    } catch (failure) {
      setSent(null);
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  return (
    <div className={styles.card} data-open={open} data-question-id={event.id} tabIndex={-1}>
      <div className={styles.heading}>{heading(event.title, answerEvent?.title ?? null, open, answers !== null)}</div>
      {questions.map((question, index) => {
        const draft = drafts[index] ?? emptyDraft;
        const answer = answers?.[index];
        const choice = question.multiSelect ? "checkbox" : "radio";
        return (
          <fieldset key={index} className={styles.question} disabled={!open}>
            <legend>
              {question.header && <span className={styles.chip}>{question.header}</span>}
              {question.question}
            </legend>
            {answer ? (
              <div className={styles.answer}>{answer.join(", ")}</div>
            ) : question.options.length === 0 ? (
              <input
                className={styles.own}
                placeholder="Write your answer"
                value={draft.own}
                onChange={(change) => update(index, (current) => ({ ...current, own: change.target.value }))}
                onKeyDown={(key) => key.key === "Enter" && !key.nativeEvent.isComposing && key.keyCode !== 229 && void submit()}
              />
            ) : (
              <>
                {question.options.map((option) => (
                  <label key={option.label} className={styles.option}>
                    <input
                      type={choice}
                      name={`${event.ref}-${index}`}
                      checked={draft.picked.includes(option.label)}
                      onChange={() => update(index, (current) => pick(question, current, option.label))}
                    />
                    <span>
                      <strong>{option.label}</strong>
                      {option.description && <span className={styles.description}>{option.description}</span>}
                    </span>
                  </label>
                ))}
                <label className={styles.option}>
                  <input
                    type={choice}
                    name={`${event.ref}-${index}`}
                    checked={draft.writing}
                    onChange={() => update(index, (current) => writeOwn(question, current))}
                  />
                  <span>
                    <strong>Other</strong>
                    {draft.writing && (
                      <input
                        className={styles.own}
                        autoFocus
                        placeholder="Write your own answer"
                        value={draft.own}
                        onChange={(change) => update(index, (current) => ({ ...current, own: change.target.value }))}
                        onKeyDown={(key) => key.key === "Enter" && !key.nativeEvent.isComposing && key.keyCode !== 229 && void submit()}
                      />
                    )}
                  </span>
                </label>
              </>
            )}
          </fieldset>
        );
      })}
      {open && (
        <div className={styles.actions}>
          <button type="button" className={styles.submit} disabled={!ready} onClick={() => void submit()}>
            Answer
          </button>
          {error && <span className={styles.error}>{error}</span>}
        </div>
      )}
    </div>
  );
}
