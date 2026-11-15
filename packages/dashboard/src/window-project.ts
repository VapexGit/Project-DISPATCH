const windowProjectKey = "dispatch.project";

export const windowProjectHeader = "x-dispatch-project";

export function windowProject(): string | null {
  return sessionStorage.getItem(windowProjectKey);
}

export function setWindowProject(path: string | null): void {
  sessionStorage.setItem(windowProjectKey, path ?? "");
}
