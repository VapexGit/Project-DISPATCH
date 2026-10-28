import { type Caller, holderOf } from "../domain/caller.js";
import { LockHeldError, NotFoundError } from "../domain/errors.js";
import { type Lock, isActive, normalizeResource } from "../domain/lock.js";
import type { Clock, LockRepository } from "../domain/ports.js";

export class LockService {
  constructor(
    private readonly locks: LockRepository,
    private readonly now: Clock = () => new Date(),
  ) {}

  acquire(caller: Caller, resource: string, ttlSeconds: number): Lock {
    const key = normalizeResource(resource);
    const holder = holderOf(caller);
    const now = this.now();
    const existing = this.locks.find(key);

    if (existing && existing.holder !== holder && isActive(existing, now)) {
      throw new LockHeldError(`${key} is held by ${existing.holder} until ${existing.expiresAt}`);
    }

    const lock = { resource: key, holder, expiresAt: new Date(now.getTime() + ttlSeconds * 1000).toISOString() };
    this.locks.save(lock);
    return lock;
  }

  heldByOther(caller: Caller, resource: string): Lock | undefined {
    const existing = this.locks.find(normalizeResource(resource));
    return existing && existing.holder !== holderOf(caller) && isActive(existing, this.now()) ? existing : undefined;
  }

  release(caller: Caller, resource: string): void {
    const key = normalizeResource(resource);
    const existing = this.locks.find(key);

    if (!existing || !isActive(existing, this.now())) throw new NotFoundError(`${key} is not locked`);
    if (existing.holder !== holderOf(caller)) throw new LockHeldError(`${key} is held by ${existing.holder}`);

    this.locks.delete(key);
  }
}
