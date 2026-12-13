import { z } from "zod";
import type { Question } from "./question.js";

export const accessStateSchema = z.object({
  fullAccess: z.boolean(),
  alwaysAllowed: z.array(z.string()),
});

export type AccessState = z.infer<typeof accessStateSchema>;

export const defaultAccess: AccessState = { fullAccess: false, alwaysAllowed: [] };

export type ApprovalSubject =
  | { readonly kind: "command"; readonly command: string }
  | { readonly kind: "edit"; readonly paths: readonly string[] }
  | { readonly kind: "tool"; readonly tool: string; readonly detail: string };

export type Approval = { readonly allowed: true } | { readonly allowed: false; readonly said: string | null };

export const allowed: Approval = { allowed: true };

const allowLabel = "Allow";
const alwaysLabel = "Always allow";
const denyLabel = "Deny";

export function approvalKey(subject: ApprovalSubject): string {
  if (subject.kind === "command") return `command:${subject.command}`;
  if (subject.kind === "edit") return `edit:${subject.paths.join("|")}`;
  return `tool:${subject.tool}`;
}

function request(subject: ApprovalSubject): { readonly action: string; readonly always: string } {
  if (subject.kind === "command") return { action: `run \`${subject.command}\``, always: "Run this exact command without asking again." };
  if (subject.kind === "edit") {
    return { action: `edit ${subject.paths.join(", ") || "files it didn't name"}`, always: "Edit these files without asking again." };
  }
  return {
    action: `use ${subject.tool}${subject.detail ? ` with ${subject.detail}` : ""}`,
    always: `Use ${subject.tool} without asking again.`,
  };
}

export function approvalQuestion(agent: string, subject: ApprovalSubject): Question {
  const { action, always } = request(subject);
  return {
    header: "Full access is off",
    question: `Allow ${agent} to ${action}?`,
    options: [
      { label: allowLabel, description: "Just this once." },
      { label: alwaysLabel, description: always },
      { label: denyLabel, description: `${agent} is told you said no and carries on without it.` },
    ],
    multiSelect: false,
  };
}

export function approvalFrom(answer: readonly string[]): { readonly approval: Approval; readonly always: boolean } {
  const [choice = denyLabel] = answer;
  if (choice === allowLabel) return { approval: allowed, always: false };
  if (choice === alwaysLabel) return { approval: allowed, always: true };
  return { approval: { allowed: false, said: choice === denyLabel ? null : choice }, always: false };
}

export function denialMessage(said: string | null): string {
  return `The user said no to this. Carry on without it.${said ? ` They said: ${said}` : ""}`;
}
