export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFoundError extends DomainError {}

export class InvalidRequestError extends DomainError {}

export class DelegationRejectedError extends DomainError {}

export class LockHeldError extends DomainError {}

export class ConflictError extends DomainError {}

export class AgentRunError extends DomainError {}

export class UnsupportedMediaTypeError extends DomainError {}

export class DesktopError extends DomainError {}
