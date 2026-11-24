import { describe, expect, it } from "vitest";
import type { Question } from "../domain/question.js";
import { MemoryAccessStore } from "../testing/fixtures.js";
import { ApprovalService } from "./approval-service.js";

const caller = { agent: "codex", taskId: "task-1" };
const npmTest = { kind: "command", command: "npm test" } as const;

function service(answers: string[][], fullAccess = false) {
  const store = new MemoryAccessStore({ fullAccess, alwaysAllowed: [] });
  const asked: Question[] = [];
  const approvals = new ApprovalService(store, {
    ask: async (_caller, questions) => {
      asked.push(...questions);
      return [{ question: questions[0]?.question ?? "", answer: answers.shift() ?? [] }];
    },
  });
  return { approvals, store, asked };
}

describe("ApprovalService", () => {
  it("allows everything without asking while full access is on", async () => {
    const { approvals, asked } = service([], true);
    expect(await approvals.decide(caller, npmTest, AbortSignal.timeout(1000))).toEqual({ allowed: true });
    expect(asked).toEqual([]);
  });

  it("asks the user while full access is off, and passes on a denial", async () => {
    const { approvals, asked } = service([["Deny"]]);
    expect(await approvals.decide(caller, npmTest, AbortSignal.timeout(1000))).toEqual({ allowed: false, said: null });
    expect(asked.map((question) => question.question)).toEqual(["Allow codex to run `npm test`?"]);
  });

  it("stops asking about something once the user always allows it, until it is forgotten", async () => {
    const { approvals, asked } = service([["Always allow"], ["Allow"]]);
    await approvals.decide(caller, npmTest, AbortSignal.timeout(1000));
    expect(await approvals.decide(caller, npmTest, AbortSignal.timeout(1000))).toEqual({ allowed: true });
    expect(asked).toHaveLength(1);
    expect(approvals.state().alwaysAllowed).toEqual(["command:npm test"]);

    expect(approvals.forget("command:npm test").alwaysAllowed).toEqual([]);
    await approvals.decide(caller, npmTest, AbortSignal.timeout(1000));
    expect(asked).toHaveLength(2);
  });

  it("saves the switch", () => {
    const { approvals, store } = service([], true);
    expect(approvals.setFullAccess(false)).toEqual({ fullAccess: false, alwaysAllowed: [] });
    expect(store.read().fullAccess).toBe(false);
    expect(approvals.fullAccess()).toBe(false);
  });
});
