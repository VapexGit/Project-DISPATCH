export interface StartupTarget {
  readonly folder: string;
  readonly file: string | null;
  readonly onlyIfNoProject: boolean;
}

export function startupTarget(search: string, storedProject: string | null): StartupTarget | null {
  if (storedProject !== null) return null;
  const params = new URLSearchParams(search);
  const open = params.get("open");
  if (open) return { folder: open, file: params.get("file") || null, onlyIfNoProject: false };
  const home = params.get("home");
  return home ? { folder: home, file: null, onlyIfNoProject: true } : null;
}
