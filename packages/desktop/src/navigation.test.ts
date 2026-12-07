import { describe, expect, it } from "vitest";
import { canOpenExternal, staysOnCoordinator } from "./navigation.js";

describe("desktop navigation", () => {
  const coordinator = new URL("http://127.0.0.1:4100");

  it.each(["http://example.com", "https://example.com", "mailto:support@example.com"])("opens %s externally", (url) => {
    expect(canOpenExternal(url)).toBe(true);
  });

  it.each(["file:///example.txt", "custom:example", "javascript:void(0)", "invalid"])("blocks external opening for %s", (url) => {
    expect(canOpenExternal(url)).toBe(false);
  });

  it("allows paths on the coordinator origin", () => {
    expect(staysOnCoordinator(`${coordinator.origin}/?home=example`, coordinator)).toBe(true);
  });

  it.each(["file:///example.txt", "http://127.0.0.1:4101/", "https://127.0.0.1:4100/", "blob:http://127.0.0.1:4100/test"])(
    "blocks navigation to %s",
    (url) => expect(staysOnCoordinator(url, coordinator)).toBe(false),
  );
});
