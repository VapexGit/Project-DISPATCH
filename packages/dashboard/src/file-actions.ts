import { createContext } from "react";

export type OpenFileAt = (path: string, line: number) => void;

export const OpenFileContext = createContext<OpenFileAt | null>(null);

export function isProjectPath(path: string): boolean {
  return path !== "" && !/^([a-zA-Z]:|[\\/~])/.test(path);
}
