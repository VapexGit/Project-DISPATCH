import { describe, expect, it } from "vitest";
import { LockHeldError, NotFoundError } from "../domain/errors.js";
import { inMemoryDatabase, openDatabase } from "../store/database.js";
import { SqliteLockRepository } from "../store/sqlite-lock-repository.js";
import { LockService } from "./lock-service.js";

const claude = { agent: "claude", taskId: null };
const codex = { agent: "codex", taskId: null };

function createService() {
  let now = new Date("2026-01-01T00:00:00.000Z");
  const service = new LockService(new SqliteLockRepository(openDatabase(inMemoryDatabase)), () => now);
  const advance = (seconds: number): void => {
    now = new Date(now.getTime() + seconds * 1000);
  };
  return { service, advance };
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

  it("only lets the holder release", () => {
    const { service } = createService();
    service.acquire(claude, "file:x", 60);
    expect(() => service.release(codex, "file:x")).toThrow(LockHeldError);
    service.release(claude, "file:x");
    expect(() => service.release(claude, "file:x")).toThrow(NotFoundError);
  });
});
