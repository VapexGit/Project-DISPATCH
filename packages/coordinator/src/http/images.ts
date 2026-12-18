import { readFile, realpath } from "node:fs/promises";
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

const realPath = (path: string): Promise<string | null> => realpath(resolve(path)).catch(() => null);

export function createImageHandler(directories: readonly string[]): ImageHandler {
  return async (path, response) => {
    const requested = path ? await realPath(path) : null;
    if (!requested) throw new NotFoundError(`No image at ${path ?? ""}`);
    const roots = await Promise.all(directories.map(realPath));
    const type = imageTypes[extname(requested).toLowerCase()];
    if (!type || !roots.some((root) => root && requested.startsWith(root + sep))) {
      throw new NotFoundError("Only agent images can be served");
    }
    const body = await readFile(requested).catch(() => {
      throw new NotFoundError(`No image at ${requested}`);
    });
    response.writeHead(200, { "content-type": type, "cache-control": "private, max-age=31536000, immutable" }).end(body);
  };
}
