import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileAttachmentStore, safeFileName } from "./file-attachment-store.js";

describe("FileAttachmentStore", () => {
  let root = "";

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("keeps each file's name in its own folder so two uploads of the same name don't collide", () => {
    root = mkdtempSync(join(tmpdir(), "coordinator-attachments-"));
    const store = new FileAttachmentStore(join(root, "attachments"));

    const first = store.save("report.pdf", Buffer.from("pdf bytes").toString("base64"));
    const second = store.save("report.pdf", Buffer.from("other").toString("base64"));

    expect(basename(first)).toBe("report.pdf");
    expect(dirname(dirname(first))).toBe(join(root, "attachments"));
    expect(first).not.toBe(second);
    expect(readFileSync(first, "utf8")).toBe("pdf bytes");
    expect(readFileSync(store.save("empty.txt", ""), "utf8")).toBe("");
  });

  it("turns names that could leave the folder or break on Windows into safe ones", () => {
    expect(safeFileName("../../secret.txt")).toBe(".._.._secret.txt");
    expect(safeFileName("..")).toBe("attachment");
    expect(safeFileName('a:b*c?"d<e>f|g.md')).toBe("a_b_c__d_e_f_g.md");
    expect(safeFileName("notes. ")).toBe("notes");
    expect(safeFileName(".env")).toBe(".env");
  });

  it("removes uploads older than the cutoff and keeps newer ones", async () => {
    root = mkdtempSync(join(tmpdir(), "coordinator-attachments-"));
    const store = new FileAttachmentStore(join(root, "attachments"));
    const old = store.save("old.txt", "b2xk");
    const fresh = store.save("new.txt", "bmV3");
    const weekAgo = new Date(Date.now() - 8 * 86_400_000);
    utimesSync(dirname(old), weekAgo, weekAgo);

    expect(await store.removeOlderThan(new Date(Date.now() - 7 * 86_400_000))).toBe(1);
    expect(existsSync(dirname(old))).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(await new FileAttachmentStore(join(root, "missing")).removeOlderThan(new Date())).toBe(0);
  });
});
