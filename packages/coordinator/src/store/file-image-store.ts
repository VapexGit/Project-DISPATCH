import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { NotFoundError } from "../domain/errors.js";
import type { ImageStore, StoredImage } from "../domain/ports.js";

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

  read(path: string): StoredImage {
    const mediaType = Object.keys(extensions).find((type) => extensions[type] === extname(path));
    if (!mediaType) throw new NotFoundError(`No image at ${path}`);
    return { base64: readFileSync(path).toString("base64"), mediaType };
  }
}
