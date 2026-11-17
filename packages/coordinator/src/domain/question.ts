import { z } from "zod";
import { InvalidRequestError } from "./errors.js";

export const questionSchema = z.object({
  question: z.string().trim().min(1).describe("The full question, ending with a question mark."),
  header: z.string().trim().max(24).optional().describe("A short label shown as a chip above the question."),
  options: z
    .array(
      z.object({
        label: z.string().trim().min(1).describe("The choice as the user sees it, 1-5 words."),
        description: z.string().trim().optional().describe("What picking this choice means."),
      }),
    )
    .max(4)
    .refine((options) => options.length !== 1, "Give 2-4 options, or none for an open question")
    .default([])
    .describe("2-4 choices, or leave it out to let the user answer in their own words."),
  multiSelect: z.boolean().default(false).describe("Let the user tick several options instead of one."),
});

export type Question = z.infer<typeof questionSchema>;

export const questionsSchema = z.array(questionSchema).min(1).max(4);

export const answersSchema = z.array(z.array(z.string().trim().min(1)));

export type Answers = z.infer<typeof answersSchema>;

export interface AnsweredQuestion {
  readonly question: string;
  readonly answer: readonly string[];
}

function choiceHint(question: Question): string {
  if (question.options.length === 0) return "";
  return question.multiSelect ? " (tick any)" : " (pick one)";
}

export function agentQuestionMessage(agent: string, taskId: string, questionId: string, questions: readonly Question[]): string {
  const lines = [`Dispatch question from ${agent} (task ${taskId}). It is waiting for your answer:`];
  questions.forEach((question, index) => {
    const header = question.header ? `[${question.header}] ` : "";
    lines.push(`${index + 1}. ${header}${question.question}${choiceHint(question)}`);
    for (const option of question.options) lines.push(`   - ${option.label}${option.description ? `: ${option.description}` : ""}`);
  });
  lines.push(
    `Answer with answer_question("${questionId}", answers): one list per question, holding the option labels you pick or your own words, such as [["Option label"], ["Your own words"]].`,
  );
  return lines.join("\n");
}

export function pairAnswers(questions: readonly Question[], answers: Answers): AnsweredQuestion[] {
  if (answers.length !== questions.length) {
    throw new InvalidRequestError(`Expected ${questions.length} answers, got ${answers.length}`);
  }
  return questions.map((question, index) => {
    const answer = answers[index] ?? [];
    if (answer.length === 0) throw new InvalidRequestError(`Answer "${question.question}"`);
    if (!question.multiSelect && answer.length > 1) {
      throw new InvalidRequestError(`"${question.question}" takes one answer`);
    }
    return { question: question.question, answer };
  });
}
