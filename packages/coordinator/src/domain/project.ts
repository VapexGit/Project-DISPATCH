import { z } from "zod";

export const projectSchema = z.object({
  path: z.string(),
  name: z.string(),
  folderId: z.string().nullable(),
  lastOpenedAt: z.string(),
  trustedAt: z.string().nullable(),
});

export type Project = z.infer<typeof projectSchema>;

const invalidNameCharacters = /[<>:"/\\|?*\u0000-\u001f]/;

export function isValidFolderName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length > 0 && trimmed.length <= 120 && trimmed !== "." && trimmed !== ".." && !invalidNameCharacters.test(trimmed);
}
