import { resolve } from "node:path";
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
    /^(file|studio|browser|desktop):.+$/,
    "Resource must be file:<path>, studio:<studio_id>:<instance path>, browser:<profile> or desktop:main",
  );

export function normalizeResource(resource: string, projectDir: string | null): string {
  if (!resource.startsWith("file:")) return resource;
  const path = resource.slice("file:".length);
  const full = projectDir ? resolve(projectDir, path) : path.replace(/^\.[\\/]/, "");
  return `file:${full.replaceAll("\\", "/").toLowerCase()}`;
}

export function concernsProject(lock: Lock, projectDir: string): boolean {
  if (!lock.resource.startsWith("file:")) return true;
  const root = normalizeResource("file:.", projectDir);
  return lock.resource === root || lock.resource.startsWith(root.endsWith("/") ? root : `${root}/`);
}

export function isActive(lock: Lock, now: Date): boolean {
  return Date.parse(lock.expiresAt) > now.getTime();
}

export function lockReleasedNotice(resource: string, releasedBy: string, reason: string): string {
  return [
    `Dispatch notice: ${releasedBy} released your lock on ${resource}.`,
    `What it is about to do: ${reason}`,
    `Stop writing to ${resource}, and call acquire_lock before you touch it again.`,
  ].join("\n");
}
