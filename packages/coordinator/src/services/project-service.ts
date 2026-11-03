import { existsSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { InvalidRequestError, NotFoundError } from "../domain/errors.js";
import type { Clock, ProjectContext, ProjectRepository } from "../domain/ports.js";
import { type Project, isValidFolderName } from "../domain/project.js";
import { ProjectFiles } from "./project-files.js";

function isAlreadyExists(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "EEXIST";
}

export class ProjectService implements ProjectContext {
  private current: string | null = null;

  constructor(
    private readonly projects: ProjectRepository,
    private readonly now: Clock = () => new Date(),
  ) {}

  currentPath(): string | null {
    return this.current;
  }

  chosenPath(requested: string | undefined): string | null {
    if (requested === undefined) return this.current;
    if (requested === "") return null;
    const full = resolve(requested);
    return this.projects.find(full) && existsSync(full) ? full : null;
  }

  project(path: string | null): Project | null {
    return path ? (this.projects.find(path) ?? null) : null;
  }

  async open(path: string): Promise<Project> {
    const full = resolve(path);
    const info = await stat(full).catch(() => {
      throw new NotFoundError(`${full} does not exist`);
    });
    if (!info.isDirectory()) throw new InvalidRequestError(`${full} is not a folder`);

    const project: Project = { path: full, name: basename(full) || full, lastOpenedAt: this.now().toISOString() };
    this.projects.save(project);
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

  recent(limit: number): Project[] {
    return this.projects.recent(limit).filter((project) => existsSync(project.path));
  }

  forget(path: string): void {
    this.projects.remove(resolve(path));
  }

  files(path: string | null): ProjectFiles {
    if (!path) throw new InvalidRequestError("Open a project first");
    return new ProjectFiles(path);
  }
}
