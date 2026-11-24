import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { type AccessState, accessStateSchema, defaultAccess } from "../domain/access.js";
import type { AccessStore } from "../domain/ports.js";

function parsed(text: string): AccessState {
  try {
    return accessStateSchema.catch(defaultAccess).parse(JSON.parse(text));
  } catch {
    return defaultAccess;
  }
}

export class FileAccessStore implements AccessStore {
  constructor(private readonly path: string) {}

  read(): AccessState {
    return existsSync(this.path) ? parsed(readFileSync(this.path, "utf8")) : defaultAccess;
  }

  write(state: AccessState): void {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, `${JSON.stringify(state, null, 2)}\n`);
  }
}
