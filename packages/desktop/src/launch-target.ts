import { basename, dirname, resolve } from "node:path";

export interface LaunchTarget {
  readonly folder: string;
  readonly file: string | null;
}

export function launchTarget(
  argv: readonly string[],
  ownArgs: number,
  workingDirectory: string,
  isDirectory: (path: string) => boolean | null,
): LaunchTarget | null {
  const arg = argv.slice(ownArgs).find((candidate) => !candidate.startsWith("-"));
  if (!arg) return null;
  const path = resolve(workingDirectory, arg);
  const directory = isDirectory(path);
  if (directory === null) return null;
  return directory ? { folder: path, file: null } : { folder: dirname(path), file: basename(path) };
}

export function windowUrl(base: string, target: LaunchTarget | null, home: string, first: boolean): string {
  if (!target) return `${base}/?${new URLSearchParams(first ? { home } : { open: home })}`;
  const params = new URLSearchParams({ open: target.folder });
  if (target.file) params.set("file", target.file);
  return `${base}/?${params}`;
}
