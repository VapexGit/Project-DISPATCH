import { ApiError, type Project, api } from "./api";

export interface StartupTarget {
  readonly folder: string;
  readonly file: string | null;
}

export function startupTarget(search: string, storedProject: string | null): StartupTarget | null {
  if (storedProject !== null) return null;
  const params = new URLSearchParams(search);
  const open = params.get("open");
  return open ? { folder: open, file: params.get("file") || null } : null;
}

export function confirmProject(folder: string): boolean {
  return window.confirm(
    `Trust this project folder?\n\n${folder}\n\nAgents can read and edit files throughout this folder. Opening it resumes any queued tasks. Only continue if you trust its contents.`,
  );
}

const untrustedStatus = 403;

export async function openProject(folder: string, open = api.openProject, confirm = confirmProject): Promise<Project | null> {
  try {
    return await open(folder, false);
  } catch (cause) {
    if (!(cause instanceof ApiError && cause.status === untrustedStatus)) throw cause;
  }
  return confirm(folder) ? open(folder, true) : null;
}
