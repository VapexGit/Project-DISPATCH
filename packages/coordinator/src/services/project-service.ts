import { existsSync, statSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { InvalidRequestError, NotFoundError, UntrustedProjectError } from "../domain/errors.js";
import type { Clock, Logger, ProjectContext, ProjectMoveListener, ProjectRepository } from "../domain/ports.js";
import { type Project, isValidFolderName } from "../domain/project.js";
import { folderIdFrom, folderIdOf, renamedFolder } from "./folder-id.js";
import { ProjectFiles } from "./project-files.js";

function isAlreadyExists(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "EEXIST";
}

function later(first: string, second: string | undefined): string {
  return second !== undefined && second > first ? second : first;
}

export class ProjectService implements ProjectContext {
  private readonly trusted = new Map<string, string | null>();
  private current: string | null = null;

  constructor(
    private readonly projects: ProjectRepository,
    private readonly moveListeners: readonly ProjectMoveListener[],
    private readonly logger: Logger,
    private readonly now: Clock = () => new Date(),
  ) {}

  currentPath(): string | null {
    return this.current && this.isTrusted(this.current) ? this.current : null;
  }

  isTrusted(path: string): boolean {
    const id = this.trusted.get(path);
    if (id === undefined) return false;
    try {
      const info = statSync(path, { bigint: true });
      return info.isDirectory() && folderIdFrom(info) === id;
    } catch {
      return false;
    }
  }

  chosenPath(requested: string | undefined): string | null {
    if (requested === undefined) return this.currentPath();
    if (requested === "") return null;
    const full = resolve(requested);
    return this.isTrusted(full) ? full : null;
  }

  project(path: string | null): Project | null {
    return path ? (this.projects.find(path) ?? null) : null;
  }

  open(path: string): Promise<Project> {
    return this.openFolder(path, true);
  }

  reopen(path: string): Promise<Project> {
    return this.openFolder(path, false);
  }

  private async openFolder(path: string, trust: boolean): Promise<Project> {
    const full = resolve(path);
    const info = await stat(full, { bigint: true }).catch(() => {
      throw new NotFoundError(`${full} does not exist`);
    });
    if (!info.isDirectory()) throw new InvalidRequestError(`${full} is not a folder`);

    const folderId = folderIdFrom(info);
    if (folderId) await this.adoptMovedProjects(full, folderId);
    const now = this.now().toISOString();
    const stored = this.projects.find(full);
    const trustedAt = trust ? now : stored?.folderId === folderId ? (stored?.trustedAt ?? null) : null;
    if (!trustedAt) throw new UntrustedProjectError(`Trust ${full} before opening it`);
    const project: Project = { path: full, name: basename(full) || full, folderId, lastOpenedAt: now, trustedAt };
    this.projects.save(project);
    this.trusted.set(full, folderId);
    this.current = full;
    return project;
  }

  async create(parentDir: string, name: string): Promise<Project> {
    if (!isValidFolderName(name)) throw new InvalidRequestError(`"${name}" is not a valid folder name`);
    const parent = resolve(parentDir);
    if (!existsSync(parent)) throw new NotFoundError(`${parent} does not exist`);
    const full = join(parent, name.trim());
    await mkdir(full).catch((error: unknown) => {
      throw isAlreadyExists(error) ? new InvalidRequestError(`${full} already exists`) : error;
    });
    return this.open(full);
  }

  close(path: string | null): void {
    if (this.current === path) this.current = null;
  }

  async recent(limit: number): Promise<Project[]> {
    await Promise.all(this.projects.recent(limit).map((project) => this.follow(project)));
    return this.projects.recent(limit).filter((project) => existsSync(project.path));
  }

  forget(path: string): void {
    const full = resolve(path);
    this.projects.forget(full);
  }

  files(path: string | null): ProjectFiles {
    if (!path) throw new InvalidRequestError("Open a project first");
    return new ProjectFiles(path);
  }

  private async follow(project: Project): Promise<void> {
    if (existsSync(project.path)) return this.recordFolderId(project.path);
    if (project.folderId === null) return;
    const renamed = await renamedFolder(project.path, project.folderId);
    if (renamed) await this.move(project.path, renamed);
  }

  private async recordFolderId(path: string): Promise<void> {
    const folderId = await folderIdOf(path);
    const stored = this.projects.find(path);
    if (stored && stored.folderId !== folderId) this.projects.save({ ...stored, folderId, trustedAt: null });
  }

  private async adoptMovedProjects(path: string, folderId: string): Promise<void> {
    const moved = this.projects.withFolderId(folderId).filter((project) => project.path !== path && !existsSync(project.path));
    for (const project of moved) await this.move(project.path, path);
  }

  private async move(from: string, to: string): Promise<void> {
    const moved = this.projects.find(from);
    if (!moved) return;
    const existing = this.projects.find(to);
    this.projects.remove(from);
    this.projects.save({ path: to, name: basename(to) || to, folderId: moved.folderId, lastOpenedAt: later(moved.lastOpenedAt, existing?.lastOpenedAt), trustedAt: moved.trustedAt });
    if (this.trusted.get(from) === moved.folderId) this.trusted.set(to, moved.folderId);
    this.trusted.delete(from);
    if (this.current === from) this.current = to;
    this.logger.info("project folder moved", { from, to });

    const results = await Promise.allSettled(this.moveListeners.map(async (listener) => listener.projectMoved(from, to)));
    for (const result of results) {
      if (result.status === "rejected") {
        this.logger.error("could not move project data", { from, to, error: result.reason instanceof Error ? result.reason.message : String(result.reason) });
      }
    }
  }
}
