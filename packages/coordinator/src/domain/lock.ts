import { z } from "zod";

export const lockSchema = z.object({
  resource: z.string(),
  holder: z.string(),
  expiresAt: z.string(),
});

export type Lock = z.infer<typeof lockSchema>;

export const resourceSchema = z
  .string()
  .regex(
    /^(file|studio|browser):.+$/,
    "Resource must be file:<path>, studio:<studio_id>:<instance path> or browser:<profile>",
  );

export function normalizeResource(resource: string): string {
  if (!resource.startsWith("file:")) return resource;
  const path = resource
    .slice("file:".length)
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .toLowerCase();
  return `file:${path}`;
}

export function isActive(lock: Lock, now: Date): boolean {
  return Date.parse(lock.expiresAt) > now.getTime();
}
