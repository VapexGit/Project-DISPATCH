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
