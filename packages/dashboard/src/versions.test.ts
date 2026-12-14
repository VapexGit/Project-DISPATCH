import { describe, expect, it } from "vitest";
import type { CapabilityReport } from "./api";
import { availableUpdate, installOutcome, isNewer, updateOutcome } from "./versions";

function report(version: string | null, latestVersion: string | null, installed = true): CapabilityReport {
  return { version, latestVersion, mcpServers: [], skills: [], installed, error: null };
}

describe("installOutcome", () => {
  it("reports the installed version, or that the CLI still can't be found", () => {
    expect(installOutcome(report("2.1.400", "2.1.400"))).toEqual({ state: "done", message: "Installed v2.1.400" });
    expect(installOutcome(report(null, "2.1.400", false)).state).toBe("failed");
    expect(installOutcome(undefined).state).toBe("failed");
  });
});

describe("isNewer", () => {
  it("compares each part as a number", () => {
    expect(isNewer("2.1.316", "2.1.311")).toBe(true);
    expect(isNewer("0.166.0", "0.165.9")).toBe(true);
    expect(isNewer("2.10.0", "2.9.0")).toBe(true);
    expect(isNewer("2.1.311", "2.1.311")).toBe(false);
    expect(isNewer("2.1.300", "2.1.311")).toBe(false);
  });
});

describe("availableUpdate", () => {
  it("offers the latest version only when it is newer than the installed one", () => {
    expect(availableUpdate(report("2.1.311", "2.1.316"))).toBe("2.1.316");
    expect(availableUpdate(report("2.1.316", "2.1.316"))).toBeNull();
    expect(availableUpdate(report("2.1.317", "2.1.316"))).toBeNull();
    expect(availableUpdate(report(null, "2.1.316"))).toBeNull();
    expect(availableUpdate(report("2.1.311", null))).toBeNull();
    expect(availableUpdate(undefined)).toBeNull();
  });
});

describe("updateOutcome", () => {
  it("says what the update changed", () => {
    expect(updateOutcome("0.165.0", "0.166.0")).toBe("Updated to v0.166.0");
    expect(updateOutcome("0.166.0", "0.166.0")).toBe("Already up to date (v0.166.0)");
    expect(updateOutcome("0.165.0", null)).toBe("Updated, but the new version could not be read");
  });
});
