import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UntrustedProjectError } from "../domain/errors.js";
import type { Logger, ProjectMoveListener } from "../domain/ports.js";
import { inMemoryDatabase, openDatabase } from "../store/database.js";
import { SqliteProjectRepository } from "../store/sqlite-project-repository.js";
import { ProjectService } from "./project-service.js";

class RecordingListener implements ProjectMoveListener {
  readonly moves: [string, string][] = [];
  constructor(private readonly failure: Error | null = null) {}

  async projectMoved(from: string, to: string): Promise<void> {
    this.moves.push([from, to]);
    if (this.failure) throw this.failure;
  }
}

describe("ProjectService following a moved folder", () => {
  let root: string;
  let repository: SqliteProjectRepository;
  let listener: RecordingListener;
  let errors: string[];
  let service: ProjectService;
  const logger: Logger = { info: () => {}, error: (message) => errors.push(message) };

  const folder = (...parts: string[]): string => {
    const path = join(root, ...parts);
    mkdirSync(path, { recursive: true });
    return path;
  };
  const names = async (): Promise<string[]> => (await service.recent(10)).map((project) => project.name);

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "dispatch-projects-"));
    repository = new SqliteProjectRepository(openDatabase(inMemoryDatabase));
    listener = new RecordingListener();
    errors = [];
    service = new ProjectService(repository, [listener], logger, () => new Date("2026-11-20T00:00:00.000Z"));
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("follows a folder renamed in place and keeps it open", async () => {
    const before = folder("Sample%Project");
    await service.open(before);
    const after = join(root, "Project DISPATCH");
    renameSync(before, after);

    expect(await names()).toEqual(["Project DISPATCH"]);
    expect(listener.moves).toEqual([[before, after]]);
    expect(service.currentPath()).toBe(after);
    expect(repository.find(before)).toBeUndefined();
  });

  it("adopts the old project when its folder is opened from somewhere else", async () => {
    const before = folder("game");
    await service.open(before);
    const after = join(folder("elsewhere"), "game renamed");
    renameSync(before, after);

    expect(await names()).toEqual([]);
    await service.open(after);

    expect(await names()).toEqual(["game renamed"]);
    expect(listener.moves).toEqual([[before, after]]);
  });

  it("records the folder ID of a project saved before IDs existed", async () => {
    const before = folder("legacy");
    repository.save({ path: before, name: "legacy", folderId: null, lastOpenedAt: "2026-11-01T00:00:00.000Z", trustedAt: null });
    await service.recent(10);
    const after = join(root, "legacy renamed");
    renameSync(before, after);

    expect(await names()).toEqual(["legacy renamed"]);
    expect(listener.moves).toEqual([[before, after]]);
  });

  it("merges into a project already opened at the new path", async () => {
    const before = folder("old");
    await service.open(before);
    const after = join(root, "new");
    renameSync(before, after);
    repository.save({ path: after, name: "new", folderId: null, lastOpenedAt: "2026-12-01T00:00:00.000Z", trustedAt: null });

    const recent = await service.recent(10);

    expect(recent.map((project) => [project.name, project.lastOpenedAt])).toEqual([["new", "2026-12-01T00:00:00.000Z"]]);
    expect(listener.moves).toEqual([[before, after]]);
  });

  it("still lists the moved project when moving its data fails", async () => {
    service = new ProjectService(repository, [new RecordingListener(new Error("busy"))], logger);
    const before = folder("busy");
    await service.open(before);
    renameSync(before, join(root, "busy renamed"));

    expect(await names()).toEqual(["busy renamed"]);
    expect(errors).toEqual(["could not move project data"]);
  });
});

describe("ProjectService remembering trust", () => {
  let root: string;
  let repository: SqliteProjectRepository;
  const logger: Logger = { info: () => {}, error: () => {} };
  const restarted = (): ProjectService => new ProjectService(repository, [], logger);

  const folder = (name: string): string => {
    const path = join(root, name);
    mkdirSync(path);
    return path;
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "dispatch-trust-"));
    repository = new SqliteProjectRepository(openDatabase(inMemoryDatabase));
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("reopens a folder trusted before a restart without asking again", async () => {
    const game = folder("game");
    await restarted().open(game);

    const service = restarted();
    expect(service.isTrusted(game)).toBe(false);
    await service.reopen(game);

    expect(service.isTrusted(game)).toBe(true);
    expect(service.currentPath()).toBe(game);
  });

  it("refuses to reopen a folder that was never trusted", async () => {
    const service = restarted();
    await expect(service.reopen(folder("stranger"))).rejects.toThrow(UntrustedProjectError);
    expect(service.currentPath()).toBeNull();
  });

  it("asks again after the project is forgotten, while the open session keeps working", async () => {
    const game = folder("game");
    const service = restarted();
    await service.open(game);
    service.forget(game);

    expect(service.isTrusted(game)).toBe(true);
    await expect(restarted().reopen(game)).rejects.toThrow(UntrustedProjectError);
  });

  it("asks again when a different folder now sits at the trusted path", async () => {
    const game = folder("game");
    await restarted().open(game);
    rmSync(game, { recursive: true });
    mkdirSync(game);

    await expect(restarted().reopen(game)).rejects.toThrow(UntrustedProjectError);
    expect(repository.find(game)?.trustedAt).not.toBeNull();
    await restarted().recent(10);
    expect(repository.find(game)?.trustedAt).toBeNull();
  });

  it("keeps trust when a trusted folder is renamed", async () => {
    const before = folder("old");
    await restarted().open(before);
    const after = join(root, "new");
    renameSync(before, after);

    await expect(restarted().reopen(after)).resolves.toMatchObject({ path: after });
  });
});
