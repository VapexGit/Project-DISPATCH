import type { Task } from "./api";

export interface Conversation {
  readonly id: string;
  readonly agent: string;
  readonly turns: readonly Task[];
  readonly root: Task;
  readonly latest: Task;
  readonly current: Task;
}

export interface Conversations {
  readonly list: readonly Conversation[];
  readonly byId: ReadonlyMap<string, Conversation>;
  readonly byTaskId: ReadonlyMap<string, Task>;
  readonly rootOf: ReadonlyMap<string, string>;
}

function droppedReply(turn: Task): boolean {
  return turn.continuesId !== null && turn.status === "failed" && turn.startedAt === null;
}

export function buildConversations(tasks: readonly Task[]): Conversations {
  const byTaskId = new Map(tasks.map((task) => [task.id, task]));
  const nextOf = new Map<string, Task>();
  for (const task of tasks) if (task.continuesId) nextOf.set(task.continuesId, task);

  const roots = tasks.filter((task) => !task.continuesId || !byTaskId.has(task.continuesId));
  const list: Conversation[] = [];
  const rootOf = new Map<string, string>();

  for (const root of roots) {
    const turns: Task[] = [];
    for (let turn: Task | undefined = root; turn; turn = nextOf.get(turn.id)) {
      turns.push(turn);
      rootOf.set(turn.id, root.id);
    }
    const latest = turns.at(-1) ?? root;
    const shown = turns.filter((turn) => !droppedReply(turn));
    const current = shown.find((turn) => turn.status === "running") ?? shown.at(-1) ?? root;
    list.push({ id: root.id, agent: root.agent, turns: shown, root, latest, current });
  }

  return { list, byTaskId, byId: new Map(list.map((conversation) => [conversation.id, conversation])), rootOf };
}

export function delegatedFrom(conversations: readonly Conversation[], turns: readonly Task[]): Conversation[] {
  const turnIds = new Set(turns.map((turn) => turn.id));
  return conversations.filter(({ root }) => root.parentId !== null && turnIds.has(root.parentId));
}
