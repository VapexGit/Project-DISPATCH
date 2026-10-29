import { readFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { NotFoundError } from "../domain/errors.js";

const imageTypes: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export type ImageHandler = (path: string | null, response: ServerResponse) => Promise<void>;

export function createImageHandler(directories: readonly string[]): ImageHandler {
  const roots = directories.map((directory) => resolve(directory) + sep);

  return async (path, response) => {
    const requested = path ? resolve(path) : "";
    const type = imageTypes[extname(requested).toLowerCase()];
    if (!type || !roots.some((root) => requested.startsWith(root))) {
      throw new NotFoundError("Only agent images can be served");
    }
    const body = await readFile(requested).catch(() => {
      throw new NotFoundError(`No image at ${requested}`);
    });
    response.writeHead(200, { "content-type": type, "cache-control": "private, max-age=31536000, immutable" }).end(body);
  };
}
