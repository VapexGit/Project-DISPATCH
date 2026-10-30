import { describe, expect, it } from "vitest";
import type { TaskEvent } from "./api";
import { answersOf, questionSummary, questionsOf } from "./questions";

function event(kind: TaskEvent["kind"], text: string): TaskEvent {
  return { id: 1, taskId: "task", at: "2026-10-30T00:00:00Z", kind, title: null, text, ref: "q1", parent: null };
}

const questions = [
  { question: "Which theme?", header: "Theme", options: [{ label: "Dark" }, { label: "Light" }], multiSelect: false },
  { question: "Which pages?", options: [{ label: "Shop" }, { label: "Inventory" }], multiSelect: true },
];

describe("questions", () => {
  it("reads the questions and answers the coordinator recorded", () => {
    expect(questionsOf(event("question", JSON.stringify(questions)))).toEqual(questions);
    expect(answersOf(event("answer", '[["Dark"],["Shop","Settings"]]'))).toEqual([["Dark"], ["Shop", "Settings"]]);
  });

  it("falls back to nothing for text it cannot read", () => {
    expect(questionsOf(event("question", "{broken"))).toEqual([]);
    expect(answersOf(event("answer", '{"a":1}'))).toEqual([]);
  });

  it("summarizes questions and answers on one line", () => {
    expect(questionSummary(event("question", JSON.stringify(questions)))).toBe("Which theme? · Which pages?");
    expect(questionSummary(event("answer", '[["Dark"],["Shop","Settings"]]'))).toBe("Dark · Shop, Settings");
  });
});
