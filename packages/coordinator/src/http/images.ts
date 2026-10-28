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

export function createImageHandler(directory: string): ImageHandler {
  const root = resolve(directory) + sep;

  return async (path, response) => {
    const requested = path ? resolve(path) : "";
    const type = imageTypes[extname(requested).toLowerCase()];
    if (!type || !requested.startsWith(root)) throw new NotFoundError("Only generated images can be served");
    const body = await readFile(requested).catch(() => {
      throw new NotFoundError(`No image at ${requested}`);
    });
    response.writeHead(200, { "content-type": type, "cache-control": "private, max-age=31536000, immutable" }).end(body);
  };
}
