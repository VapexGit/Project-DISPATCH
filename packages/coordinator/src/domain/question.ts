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
    .min(2)
    .max(4),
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
