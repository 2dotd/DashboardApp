import { toBaseError } from '../../shared/errors/base-error.mjs';
import { logger } from '../../shared/logger/logger.mjs';

export class ToolResult {
  static success(data) {
    return {
      content: [
        {
          type: 'text',
          text: typeof data === 'string' ? data : JSON.stringify(data, null, 2),
        },
      ],
      isError: false,
    };
  }

  static error(err, prefix = '') {
    const baseErr = toBaseError(err, prefix);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(baseErr.toJSON(), null, 2),
        },
      ],
      isError: true,
    };
  }
}

export function withToolHandler(handler, errorPrefix = '') {
  return async (args, extra) => {
    try {
      const result = await handler(args, extra);
      return result?.content ? result : ToolResult.success(result);
    } catch (err) {
      const baseErr = toBaseError(err, errorPrefix);
      logger.error('MCP tool execution failed', {
        code: baseErr.code,
        statusCode: baseErr.statusCode,
        message: baseErr.message,
      });
      return ToolResult.error(baseErr);
    }
  };
}
