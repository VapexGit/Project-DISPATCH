import { existsSync } from "node:fs";
import { readdir, rename, rmdir } from "node:fs/promises";
import { join } from "node:path";

const longestSlug = 200;

function stringHash(text: string): number {
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) hash = ((hash << 5) - hash + text.charCodeAt(index)) | 0;
  return hash;
}

export function claudeProjectSlug(path: string): string {
  const slug = path.replace(/[^a-zA-Z0-9]/g, "-");
  return slug.length <= longestSlug ? slug : `${slug.slice(0, longestSlug)}-${Math.abs(stringHash(path)).toString(36)}`;
}

async function moveInto(source: string, target: string): Promise<void> {
  if (!existsSync(target)) return rename(source, target);
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(target, entry.name);
    if (!existsSync(to)) await rename(from, to);
    else if (entry.isDirectory()) await moveInto(from, to);
  }
  if ((await readdir(source)).length === 0) await rmdir(source);
}

export async function moveClaudeProject(projectsDir: string, from: string, to: string): Promise<void> {
  const source = join(projectsDir, claudeProjectSlug(from));
  const target = join(projectsDir, claudeProjectSlug(to));
  if (source !== target && existsSync(source)) await moveInto(source, target);
}
