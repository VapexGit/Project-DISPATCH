import type { Caller } from "./caller.js";
import { DelegationRejectedError } from "./errors.js";
import type { Task } from "./task.js";

export interface DelegationPlan {
  readonly parentId: string | null;
  readonly depth: number;
}

export function planDelegation(
  caller: Caller,
  target: string,
  lineage: readonly Task[],
  maxDepth: number,
): DelegationPlan {
  const parent = lineage[0];
  const root = lineage.at(-1);
  const chain = new Set([caller.agent, ...lineage.map((task) => task.agent)]);
  if (root) chain.add(root.requestedBy);

  if (chain.has(target)) {
    throw new DelegationRejectedError(
      `${target} is already part of this delegation chain (${[...chain].join(", ")})`,
    );
  }

  const depth = (parent?.depth ?? 0) + 1;
  if (depth > maxDepth) {
    throw new DelegationRejectedError(`Delegation depth ${depth} exceeds the limit of ${maxDepth}`);
  }

  return { parentId: parent?.id ?? null, depth };
}
