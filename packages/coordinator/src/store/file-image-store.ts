import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ImageStore } from "../domain/ports.js";

const extensions: Readonly<Record<string, string>> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
};

export class FileImageStore implements ImageStore {
  constructor(private readonly directory: string) {}

  save(base64: string, mediaType: string): string | null {
    const extension = extensions[mediaType];
    if (!extension) return null;
    mkdirSync(this.directory, { recursive: true });
    const path = join(this.directory, `${randomUUID()}${extension}`);
    writeFileSync(path, Buffer.from(base64, "base64"));
    return path;
  }
}
