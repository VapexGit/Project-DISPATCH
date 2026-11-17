import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { NotesStore } from "../domain/ports.js";

export class FileNotesStore implements NotesStore {
  constructor(private readonly path: string) {}

  read(): string {
    return existsSync(this.path) ? readFileSync(this.path, "utf8") : "";
  }

  write(text: string): void {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, text);
  }
}
