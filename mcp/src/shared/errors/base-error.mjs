export class BaseError extends Error {
  constructor(
    message,
    { code = 'INTERNAL_ERROR', statusCode = 500, details, cause } = {},
  ) {
    super(message, cause ? { cause } : undefined);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    if (details !== undefined) {
      this.details = details;
    }
  }

  toJSON() {
    return {
      ok: false,
      error: {
        name: this.name,
        code: this.code,
        statusCode: this.statusCode,
        message: this.message,
        ...(this.details !== undefined ? { details: this.details } : {}),
      },
    };
  }
}

export class HttpError extends BaseError {
  constructor(message, { statusCode = 500, details, cause } = {}) {
    super(message, {
      code: 'HTTP_ERROR',
      statusCode,
      details,
      cause,
    });
  }
}

export class ValidationError extends BaseError {
  constructor(message, details) {
    super(message, {
      code: 'VALIDATION_ERROR',
      statusCode: 400,
      details,
    });
  }
}

export function toBaseError(err, prefix = '') {
  if (err instanceof BaseError) {
    if (!prefix) return err;
    return new BaseError(`${prefix}: ${err.message}`, {
      code: err.code,
      statusCode: err.statusCode,
      details: err.details,
      cause: err,
    });
  }
  const rawMessage = err instanceof Error ? err.message : String(err);
  const message = prefix ? `${prefix}: ${rawMessage}` : rawMessage;
  return new BaseError(message, {
    cause: err instanceof Error ? err : undefined,
  });
}
