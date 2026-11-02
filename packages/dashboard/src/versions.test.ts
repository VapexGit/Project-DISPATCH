import { describe, expect, it } from "vitest";
import type { CapabilityReport } from "./api";
import { availableUpdate, isNewer, updateOutcome } from "./versions";

function report(version: string | null, latestVersion: string | null): CapabilityReport {
  return { version, latestVersion, mcpServers: [], skills: [], error: null };
}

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
