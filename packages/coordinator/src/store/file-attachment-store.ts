import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { AttachmentStore } from "../domain/ports.js";

const unsafeCharacters = /[<>:"/\\|?*\u0000-\u001f]/g;

export function safeFileName(name: string): string {
  return name.replace(unsafeCharacters, "_").replace(/[. ]+$/, "").trim() || "attachment";
}

export class FileAttachmentStore implements AttachmentStore {
  constructor(private readonly directory: string) {}

  save(name: string, base64: string): string {
    const folder = join(this.directory, randomUUID());
    mkdirSync(folder, { recursive: true });
    const path = join(folder, safeFileName(name));
    writeFileSync(path, Buffer.from(base64, "base64"));
    return path;
  }

  async removeOlderThan(cutoff: Date): Promise<number> {
    const names = await readdir(this.directory).catch(() => []);
    const removed = await Promise.all(
      names.map(async (name) => {
        const path = join(this.directory, name);
        const { mtimeMs } = await stat(path);
        if (mtimeMs >= cutoff.getTime()) return false;
        await rm(path, { recursive: true, force: true });
        return true;
      }),
    );
    return removed.filter(Boolean).length;
  }
}
