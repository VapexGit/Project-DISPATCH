import { createContext } from "react";

export type OpenFileAt = (path: string, line: number) => void;

interface FileActions {
  readonly open: OpenFileAt;
  readonly edit: (path: string, line: number, host: HTMLElement) => void;
  readonly detach: (host: HTMLElement) => void;
  readonly host: HTMLElement | null;
}

export const OpenFileContext = createContext<FileActions | null>(null);

export function isProjectPath(path: string): boolean {
  return path !== "" && !/^([a-zA-Z]:|[\\/~])/.test(path);
}
