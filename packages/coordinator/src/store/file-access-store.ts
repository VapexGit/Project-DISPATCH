import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { type AccessState, accessStateSchema, defaultAccess } from "../domain/access.js";
import type { AccessStore } from "../domain/ports.js";

export class FileAccessStore implements AccessStore {
  constructor(private readonly path: string) {}

  read(): AccessState {
    try {
      return accessStateSchema.parse(JSON.parse(readFileSync(this.path, "utf8")));
    } catch {
      return defaultAccess;
    }
  }

  write(state: AccessState): void {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, `${JSON.stringify(state, null, 2)}\n`);
  }
}
