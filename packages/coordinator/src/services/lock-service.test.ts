import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { InvalidRequestError, LockHeldError, NotFoundError } from "../domain/errors.js";
import type { SessionNotifier } from "../domain/ports.js";
import { inMemoryDatabase, openDatabase } from "../store/database.js";
import { SqliteLockRepository } from "../store/sqlite-lock-repository.js";
import { LockService } from "./lock-service.js";

const claude = { agent: "claude", taskId: null };
const codex = { agent: "codex", taskId: null };
const projectA = resolve("Project A");
const projectB = resolve("Project B");
const inProjectB = { agent: "codex", taskId: "in-b" };

function createService() {
  let now = new Date("2026-01-01T00:00:00.000Z");
  const notices: { holder: string; text: string }[] = [];
  const sessions: SessionNotifier = {
    projectDirFor: (caller) => (caller.taskId === inProjectB.taskId ? projectB : projectA),
    sameSession: (caller, holder) => caller.taskId === "turn-2" && holder === "claude:turn-1",
    notify: (holder, text) => {
      notices.push({ holder, text });
      return "delivered";
    },
  };
  const service = new LockService(new SqliteLockRepository(openDatabase(inMemoryDatabase)), sessions, () => now);
  const advance = (seconds: number): void => {
    now = new Date(now.getTime() + seconds * 1000);
  };
  return { service, advance, notices };
}

describe("LockService", () => {
  it("denies a resource held by someone else", () => {
    const { service } = createService();
    service.acquire(claude, "file:src/Inventory.luau", 60);
    expect(() => service.acquire(codex, "file:src/Inventory.luau", 60)).toThrow(LockHeldError);
  });

  it("treats file paths case- and slash-insensitively", () => {
    const { service } = createService();
    service.acquire(claude, "file:src\\Inventory.luau", 60);
    expect(() => service.acquire(codex, "file:./SRC/inventory.luau", 60)).toThrow(LockHeldError);
  });

  it("keeps the same relative path in two projects as two locks", () => {
    const { service } = createService();
    service.acquire(claude, "file:CLAUDE.md", 60);
    expect(service.acquire(inProjectB, "file:CLAUDE.md", 60).resource).toBe(`file:${join(projectB, "claude.md").replaceAll("\\", "/").toLowerCase()}`);
    expect(service.active(claude, true)).toHaveLength(2);
  });

  it("lists file locks from the caller's project and the shared resources", () => {
    const { service } = createService();
    service.acquire(claude, "file:CLAUDE.md", 60);
    service.acquire(inProjectB, "file:CLAUDE.md", 60);
    service.acquire(codex, "desktop:main", 60);
    const inA = service.active(claude, false).map((lock) => lock.resource);
    expect(inA).toEqual(expect.arrayContaining([`file:${join(projectA, "claude.md").replaceAll("\\", "/").toLowerCase()}`, "desktop:main"]));
    expect(inA).toHaveLength(2);
    expect(service.active(inProjectB, false)).toHaveLength(2);
  });

  it("treats an absolute path and the project-relative path as one lock", () => {
    const { service } = createService();
    service.acquire(claude, "file:src/Shop.luau", 60);
    expect(() => service.acquire(inProjectB, `file:${join(projectA, "src", "shop.luau")}`, 60)).toThrow(LockHeldError);
    expect(service.heldByOther({ agent: "user", taskId: null }, "file:src/shop.luau", projectA)?.holder).toBe("claude");
    expect(service.heldByOther({ agent: "user", taskId: null }, "file:src/shop.luau", projectB)).toBeUndefined();
  });

  it("lists only locks that have not expired", () => {
    const { service, advance } = createService();
    service.acquire(claude, "browser:main", 30);
    service.acquire(codex, "desktop:main", 90);
    advance(60);
    expect(service.active(claude, false).map((lock) => lock.resource)).toEqual(["desktop:main"]);
  });

  it("renews a lock for the same holder", () => {
    const { service, advance } = createService();
    service.acquire(claude, "studio:1:Workspace.Shop", 60);
    advance(50);
    const renewed = service.acquire(claude, "studio:1:Workspace.Shop", 60);
    expect(renewed.expiresAt).toBe("2026-01-01T00:01:50.000Z");
  });

  it("hands an expired lock to the next caller", () => {
    const { service, advance } = createService();
    service.acquire(claude, "browser:main", 60);
    advance(61);
    expect(service.acquire(codex, "browser:main", 60).holder).toBe("codex");
  });

  it("separates holders by task", () => {
    const { service } = createService();
    service.acquire({ agent: "codex", taskId: "a" }, "file:x", 60);
    expect(() => service.acquire({ agent: "codex", taskId: "b" }, "file:x", 60)).toThrow(LockHeldError);
  });

  it("lets the holder release without a reason or a notice", () => {
    const { service, notices } = createService();
    service.acquire(claude, "file:x", 60);
    expect(service.release(claude, "file:x")).toBeNull();
    expect(notices).toEqual([]);
    expect(() => service.release(claude, "file:x")).toThrow(NotFoundError);
  });

  it("lets anyone release a lock and tells the holder what they are about to do", () => {
    const { service, notices } = createService();
    service.acquire(claude, "file:SRC/Shop.luau", 60);

    expect(service.release(codex, "file:src/shop.luau", "fixing the price bug")).toBe("delivered");

    expect(notices).toHaveLength(1);
    expect(notices[0]?.holder).toBe("claude");
    expect(notices[0]?.text).toMatch(/codex released your lock on file:.*\/src\/shop\.luau\./);
    expect(notices[0]?.text).toContain("fixing the price bug");
    expect(service.acquire(codex, "file:src/shop.luau", 60).holder).toBe("codex");
  });

  it("keeps the lock when another session releases it without a reason", () => {
    const { service } = createService();
    service.acquire(claude, "file:x", 60);
    expect(() => service.release(codex, "file:x")).toThrow(InvalidRequestError);
    expect(() => service.acquire(codex, "file:x", 60)).toThrow(LockHeldError);
  });

  it("treats a lock from an earlier turn of the session as the caller's own", () => {
    const { service, notices } = createService();
    const firstTurn = { agent: "claude", taskId: "turn-1" };
    const resumed = { agent: "claude", taskId: "turn-2" };

    service.acquire(firstTurn, "file:x", 60);
    expect(service.acquire(resumed, "file:x", 60).holder).toBe("claude:turn-2");

    service.acquire(firstTurn, "file:y", 60);
    expect(service.release(resumed, "file:y")).toBeNull();
    expect(notices).toEqual([]);
  });
});
