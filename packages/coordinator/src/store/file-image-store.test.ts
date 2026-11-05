import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileImageStore } from "./file-image-store.js";

describe("FileImageStore", () => {
  let root = "";

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("writes decoded images into its folder and skips types the dashboard can't serve", () => {
    root = mkdtempSync(join(tmpdir(), "coordinator-images-"));
    const store = new FileImageStore(join(root, "images"));

    const path = store.save(Buffer.from("jpeg bytes").toString("base64"), "image/jpeg");

    expect(path && dirname(path)).toBe(join(root, "images"));
    expect(path && extname(path)).toBe(".jpg");
    expect(path && readFileSync(path, "utf8")).toBe("jpeg bytes");
    expect(path && store.read(path)).toEqual({ base64: Buffer.from("jpeg bytes").toString("base64"), mediaType: "image/jpeg" });
    expect(store.save("R0lG", "image/gif")).toBeNull();
  });

  it("removes images older than the cutoff and keeps newer ones", async () => {
    root = mkdtempSync(join(tmpdir(), "coordinator-images-"));
    const store = new FileImageStore(join(root, "images"));
    const old = store.save("b2xk", "image/png") ?? "";
    const fresh = store.save("bmV3", "image/png") ?? "";
    const weekAgo = new Date(Date.now() - 8 * 86_400_000);
    utimesSync(old, weekAgo, weekAgo);

    expect(await store.removeOlderThan(new Date(Date.now() - 7 * 86_400_000))).toBe(1);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(await new FileImageStore(join(root, "missing")).removeOlderThan(new Date())).toBe(0);
  });
});
