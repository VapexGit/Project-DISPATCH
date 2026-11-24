import { type AccessState, type Approval, type ApprovalSubject, allowed, approvalFrom, approvalKey, approvalQuestion } from "../domain/access.js";
import type { Caller } from "../domain/caller.js";
import type { AccessStore, Approvals } from "../domain/ports.js";
import type { QuestionService } from "./question-service.js";

export class ApprovalService implements Approvals {
  constructor(
    private readonly store: AccessStore,
    private readonly questions: Pick<QuestionService, "ask">,
  ) {}

  state(): AccessState {
    return this.store.read();
  }

  fullAccess(): boolean {
    return this.store.read().fullAccess;
  }

  setFullAccess(fullAccess: boolean): AccessState {
    return this.save({ ...this.store.read(), fullAccess });
  }

  forget(entry: string): AccessState {
    const state = this.store.read();
    return this.save({ ...state, alwaysAllowed: state.alwaysAllowed.filter((allowedEntry) => allowedEntry !== entry) });
  }

  async decide(caller: Caller, subject: ApprovalSubject, signal: AbortSignal): Promise<Approval> {
    const key = approvalKey(subject);
    const { fullAccess, alwaysAllowed } = this.store.read();
    if (fullAccess || alwaysAllowed.includes(key)) return allowed;
    const [answered] = await this.questions.ask(caller, [approvalQuestion(caller.agent, subject)], signal);
    const { approval, always } = approvalFrom(answered?.answer ?? []);
    if (always) this.remember(key);
    return approval;
  }

  private remember(key: string): void {
    const state = this.store.read();
    if (!state.alwaysAllowed.includes(key)) this.save({ ...state, alwaysAllowed: [...state.alwaysAllowed, key] });
  }

  private save(state: AccessState): AccessState {
    this.store.write(state);
    return state;
  }
}
