import type { CapabilityReport } from "./api";

function parts(version: string): number[] {
  return version.split(".").map(Number);
}

export function isNewer(candidate: string, current: string): boolean {
  const a = parts(candidate);
  const b = parts(current);
  const difference = Array.from({ length: Math.max(a.length, b.length) }, (_, index) => (a[index] ?? 0) - (b[index] ?? 0)).find(
    (part) => part !== 0,
  );
  return (difference ?? 0) > 0;
}

export function availableUpdate(report: CapabilityReport | undefined): string | null {
  if (!report?.version || !report.latestVersion) return null;
  return isNewer(report.latestVersion, report.version) ? report.latestVersion : null;
}

export function installOutcome(after: CapabilityReport | undefined): { readonly state: "done" | "failed"; readonly message: string } {
  if (!after?.installed) return { state: "failed", message: "The install finished, but Dispatch still can't find it. Restart Dispatch, then check again." };
  return { state: "done", message: after.version ? `Installed v${after.version}` : "Installed" };
}

export function updateOutcome(before: string | null, after: string | null): string {
  if (after === null) return "Updated, but the new version could not be read";
  return before === after ? `Already up to date (v${after})` : `Updated to v${after}`;
}
