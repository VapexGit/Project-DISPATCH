import { type Caller, holderOf } from "../domain/caller.js";
import { InvalidRequestError, LockHeldError, NotFoundError } from "../domain/errors.js";
import { type Lock, concernsProject, isActive, lockReleasedNotice, normalizeResource } from "../domain/lock.js";
import type { Clock, LockRepository, NoticeDelivery, SessionNotifier } from "../domain/ports.js";

export class LockService {
  constructor(
    private readonly locks: LockRepository,
    private readonly sessions: SessionNotifier,
    private readonly now: Clock = () => new Date(),
  ) {}

  acquire(caller: Caller, resource: string, ttlSeconds: number): Lock {
    const key = this.keyFor(caller, resource);
    const holder = holderOf(caller);
    const now = this.now();
    const existing = this.locks.find(key);

    if (existing && !this.owns(caller, existing) && isActive(existing, now)) {
      throw new LockHeldError(`${key} is held by ${existing.holder} until ${existing.expiresAt}`);
    }

    const lock = { resource: key, holder, expiresAt: new Date(now.getTime() + ttlSeconds * 1000).toISOString() };
    this.locks.save(lock);
    return lock;
  }

  active(caller: Caller, allProjects: boolean): Lock[] {
    const locks = this.locks.activeAt(this.now().toISOString());
    const projectDir = this.sessions.projectDirFor(caller);
    return allProjects || !projectDir ? locks : locks.filter((lock) => concernsProject(lock, projectDir));
  }

  heldByOther(caller: Caller, resource: string, projectDir: string | null): Lock | undefined {
    const existing = this.locks.find(normalizeResource(resource, projectDir));
    return existing && existing.holder !== holderOf(caller) && isActive(existing, this.now()) ? existing : undefined;
  }

  release(caller: Caller, resource: string, reason?: string): NoticeDelivery | null {
    const key = this.keyFor(caller, resource);
    const existing = this.locks.find(key);

    if (!existing || !isActive(existing, this.now())) throw new NotFoundError(`${key} is not locked`);

    if (this.owns(caller, existing)) {
      this.locks.delete(key);
      return null;
    }

    if (!reason) {
      throw new InvalidRequestError(`${key} is held by ${existing.holder}. Pass a reason saying what you are about to do; that session is sent it.`);
    }

    this.locks.delete(key);
    return this.sessions.notify(existing.holder, lockReleasedNotice(key, holderOf(caller), reason));
  }

  private keyFor(caller: Caller, resource: string): string {
    return normalizeResource(resource, this.sessions.projectDirFor(caller));
  }

  private owns(caller: Caller, lock: Lock): boolean {
    return lock.holder === holderOf(caller) || this.sessions.sameSession(caller, lock.holder);
  }
}
