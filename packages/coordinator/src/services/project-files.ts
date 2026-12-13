import { createHash } from "node:crypto";
import { open, readdir, stat, writeFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { ConflictError, InvalidRequestError, NotFoundError } from "../domain/errors.js";

export interface FileEntry {
  readonly name: string;
  readonly path: string;
  readonly type: "dir" | "file";
}

export interface FileContent {
  readonly path: string;
  readonly size: number;
  readonly content: string | null;
  readonly hash: string | null;
  readonly binary: boolean;
  readonly truncated: boolean;
}

export interface SavedFile {
  readonly path: string;
  readonly size: number;
  readonly hash: string;
}

const hiddenNames = new Set([".git", "node_modules"]);
const maxReadBytes = 1_000_000;
const binarySniffBytes = 8000;

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR");
}

export function contentHash(content: string | Buffer): string {
  return createHash("sha1").update(content).digest("hex");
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
      const truncated = info.size > maxReadBytes;
      return {
        path: this.toRelative(file),
        size: info.size,
        content: binary ? null : buffer.toString("utf8"),
        hash: binary || truncated ? null : contentHash(buffer),
        binary,
        truncated,
      };
    } finally {
      await handle.close();
    }
  }

  async write(relativePath: string, content: string, baseHash: string, overwrite = false): Promise<SavedFile> {
    const current = await this.read(relativePath);
    if (current.binary || current.truncated) throw new InvalidRequestError(`${relativePath} can't be edited here`);
    if (!overwrite && current.hash !== baseHash) {
      throw new ConflictError(`${relativePath} changed on disk since you opened it`);
    }
    const file = this.resolve(relativePath);
    await writeFile(file, content, "utf8");
    return { path: this.toRelative(file), size: Buffer.byteLength(content), hash: contentHash(content) };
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
