import { open, readdir, stat } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { InvalidRequestError, NotFoundError } from "../domain/errors.js";

export interface FileEntry {
  readonly name: string;
  readonly path: string;
  readonly type: "dir" | "file";
}

export interface FileContent {
  readonly path: string;
  readonly size: number;
  readonly content: string | null;
  readonly binary: boolean;
  readonly truncated: boolean;
}

const hiddenNames = new Set([".git", "node_modules"]);
const maxReadBytes = 1_000_000;
const binarySniffBytes = 8000;

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR");
}

export class ProjectFiles {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  async list(relativePath: string): Promise<FileEntry[]> {
    const directory = this.resolve(relativePath);
    const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
      throw isMissing(error) ? new NotFoundError(`${relativePath || "."} is not a folder in the project`) : error;
    });
    return entries
      .filter((entry) => !hiddenNames.has(entry.name) && (entry.isDirectory() || entry.isFile()))
      .map((entry): FileEntry => ({
        name: entry.name,
        path: this.toRelative(resolve(directory, entry.name)),
        type: entry.isDirectory() ? "dir" : "file",
      }))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
  }

  async read(relativePath: string): Promise<FileContent> {
    const file = this.resolve(relativePath);
    const info = await stat(file).catch((error: unknown) => {
      throw isMissing(error) ? new NotFoundError(`${relativePath} does not exist`) : error;
    });
    if (!info.isFile()) throw new InvalidRequestError(`${relativePath} is not a file`);

    const handle = await open(file, "r");
    try {
      const buffer = Buffer.alloc(Math.min(info.size, maxReadBytes));
      await handle.read(buffer, 0, buffer.length, 0);
      const binary = buffer.subarray(0, binarySniffBytes).includes(0);
      return {
        path: this.toRelative(file),
        size: info.size,
        content: binary ? null : buffer.toString("utf8"),
        binary,
        truncated: info.size > maxReadBytes,
      };
    } finally {
      await handle.close();
    }
  }

  private resolve(relativePath: string): string {
    const full = resolve(this.root, relativePath || ".");
    if (full !== this.root && !full.startsWith(this.root + sep)) {
      throw new InvalidRequestError("That path is outside the project");
    }
    return full;
  }

  private toRelative(full: string): string {
    return relative(this.root, full).replaceAll("\\", "/");
  }
}
