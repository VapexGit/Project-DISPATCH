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

export class UntrustedProjectError extends DomainError {}

export class AgentRunError extends DomainError {}

export class CommandMissingError extends DomainError {
  constructor(readonly command: string) {
    super(`${command} isn't installed, or Dispatch can't find it on PATH.`);
  }
}

export class UnsupportedMediaTypeError extends DomainError {}

export class DesktopError extends DomainError {}

export class SpeechServiceError extends DomainError {}
