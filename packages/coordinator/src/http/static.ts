import { readFile, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { decodePath, sendJson } from "./respond.js";

const contentTypes: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

async function isFile(path: string): Promise<boolean> {
  return stat(path).then(
    (info) => info.isFile(),
    () => false,
  );
}

export type StaticHandler = (pathname: string, response: ServerResponse) => Promise<void>;

export function createStaticHandler(directory: string): StaticHandler {
  const root = resolve(directory);
  const indexPath = join(root, "index.html");

  return async (pathname, response) => {
    const requested = normalize(join(root, decodePath(pathname)));
    const candidate = requested.startsWith(root + sep) && (await isFile(requested)) ? requested : indexPath;

    if (!(await isFile(candidate))) {
      return sendJson(response, 503, { error: "The dashboard is not built. Run npm run build." });
    }

    const body = await readFile(candidate);
    response
      .writeHead(200, { "content-type": contentTypes[extname(candidate)] ?? "application/octet-stream" })
      .end(body);
  };
}
