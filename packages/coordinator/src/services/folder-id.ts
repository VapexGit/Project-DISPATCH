import type { BigIntStats } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";

export function folderIdFrom(info: BigIntStats): string | null {
  return info.ino === 0n ? null : `${info.dev}:${info.ino}`;
}

export function folderIdOf(path: string): Promise<string | null> {
  return stat(path, { bigint: true }).then(
    (info) => (info.isDirectory() ? folderIdFrom(info) : null),
    () => null,
  );
}

export async function renamedFolder(missingPath: string, folderId: string): Promise<string | null> {
  const parent = dirname(missingPath);
  const entries = await readdir(parent, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const candidate = join(parent, entry.name);
    if (entry.isDirectory() && (await folderIdOf(candidate)) === folderId) return candidate;
  }
  return null;
}
