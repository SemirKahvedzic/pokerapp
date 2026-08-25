/**
 * Application error taxonomy.
 *
 * Every error crossing the API boundary is one of these. `message` is written
 * for the end user and is safe to display; internal detail belongs in
 * `cause`, which is logged server-side and never serialised to the client.
 */

export const ERROR_CODES = {
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL: 'INTERNAL',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface FieldIssue {
  path: string;
  message: string;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly issues?: FieldIssue[];

  constructor(
    code: ErrorCode,
    status: number,
    message: string,
    options?: { issues?: FieldIssue[]; cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = new.target.name;
    this.code = code;
    this.status = status;
    this.issues = options?.issues;
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'That request could not be understood.', cause?: unknown) {
    super(ERROR_CODES.BAD_REQUEST, 400, message, { cause });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'You need to sign in to continue.', cause?: unknown) {
    super(ERROR_CODES.UNAUTHORIZED, 401, message, { cause });
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = "You don't have permission to perform this action.",
    cause?: unknown,
  ) {
    super(ERROR_CODES.FORBIDDEN, 403, message, { cause });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'We could not find what you were looking for.', cause?: unknown) {
    super(ERROR_CODES.NOT_FOUND, 404, message, { cause });
  }
}

/**
 * Raised when the request is well-formed but the resource is not in a state
 * that allows it - an invalid state-machine transition, or a concurrent
 * moderator action that already moved the session on.
 */
export class ConflictError extends AppError {
  constructor(message = 'That action is no longer available.', cause?: unknown) {
    super(ERROR_CODES.CONFLICT, 409, message, { cause });
  }
}

export class ValidationError extends AppError {
  constructor(issues: FieldIssue[], message = 'Please check the highlighted fields.') {
    super(ERROR_CODES.VALIDATION_FAILED, 422, message, { issues });
  }
}

export class RateLimitError extends AppError {
  readonly retryAfterSeconds: number;

  constructor(
    retryAfterSeconds: number,
    message = 'Too many attempts. Please slow down.',
  ) {
    super(ERROR_CODES.RATE_LIMITED, 429, message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Narrow an unknown thrown value to an AppError. */
export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/**
 * Shape returned to clients. Deliberately excludes stack traces and `cause`.
 */
export interface ErrorResponseBody {
  error: {
    code: ErrorCode;
    message: string;
    issues?: FieldIssue[];
  };
}

export function toErrorResponseBody(error: AppError): ErrorResponseBody {
  return {
    error: {
      code: error.code,
      message: error.message,
      ...(error.issues ? { issues: error.issues } : {}),
    },
  };
}
