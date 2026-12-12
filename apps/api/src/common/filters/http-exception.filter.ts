import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Request, Response } from 'express';
import * as Sentry from '@sentry/nestjs';

const GENERIC_SERVER_ERROR = 'Internal server error';

const INTERNAL_DETAIL_PATTERNS: RegExp[] = [
  /\bprisma\b/i,
  /PrismaClient\w*/,
  /Invalid `prisma\./i,
  /\b(SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+\S+\s+SET|DELETE\s+FROM)\b/i,
  /\b(relation|column|constraint|table)\s+"[^"]+"/i,
  /\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)\b/,
  /postgres(ql)?:\/\//i,
  /\n\s+at\s+\S+/,
];

function containsInternalDetails(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return INTERNAL_DETAIL_PATTERNS.some((pattern) => pattern.test(value));
}

function sanitizeClientMessages(raw: unknown, fallback: string): string[] {
  const list = Array.isArray(raw) ? raw : [raw];
  const sanitized = list
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0 && !containsInternalDetails(item));

  return sanitized.length > 0 ? sanitized : [fallback];
}

function getSafePath(request: Request): string {
  const raw = request.path || request.originalUrl || request.url || '';
  return raw.split('?')[0];
}

function mapPrismaKnownError(error: Prisma.PrismaClientKnownRequestError): {
  status: number;
  message: string;
} {
  switch (error.code) {
    case 'P2002':
      return {
        status: HttpStatus.CONFLICT,
        message: 'A record with this value already exists.',
      };
    case 'P2025':
      return {
        status: HttpStatus.NOT_FOUND,
        message: 'The requested resource was not found.',
      };
    case 'P2003':
      return {
        status: HttpStatus.BAD_REQUEST,
        message: 'Invalid reference to a related resource.',
      };
    default:
      return {
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: GENERIC_SERVER_ERROR,
      };
  }
}

function mapBodyParserError(
  exception: unknown,
): { status: number; message: string } | null {
  if (typeof exception !== 'object' || exception === null) return null;
  const err = exception as { type?: unknown };
  if (err.type === 'entity.parse.failed') {
    return {
      status: HttpStatus.BAD_REQUEST,
      message: 'Invalid JSON payload.',
    };
  }
  if (err.type === 'entity.too.large') {
    return {
      status: HttpStatus.PAYLOAD_TOO_LARGE,
      message: 'Request payload is too large.',
    };
  }
  return null;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let messages: string[] = [GENERIC_SERVER_ERROR];
    let code: string | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      const fallback =
        status >= HttpStatus.INTERNAL_SERVER_ERROR
          ? GENERIC_SERVER_ERROR
          : 'Request failed.';

      if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const resObj = exceptionResponse as Record<string, unknown>;
        messages = sanitizeClientMessages(resObj['message'], fallback);
        if (typeof resObj['code'] === 'string') {
          code = resObj['code'];
        }
      } else {
        messages = sanitizeClientMessages(exceptionResponse, fallback);
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const mapped = mapPrismaKnownError(exception);
      status = mapped.status;
      messages = [mapped.message];
    } else {
      const bodyParserMapped = mapBodyParserError(exception);
      if (bodyParserMapped) {
        status = bodyParserMapped.status;
        messages = [bodyParserMapped.message];
      }
      // All other Error / Prisma / pg / unknown throws stay 500 with
      // GENERIC_SERVER_ERROR so raw database or stack details never leak.
    }

    const safePath = getSafePath(request);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `Unhandled exception on ${request.method} ${safePath}`,
        exception instanceof Error
          ? exception.stack || exception.message
          : String(exception),
      );
      // Sentry's beforeSend already filters by status code, but capturing
      // explicitly here gives us route context (path + method) on every
      // 5xx so triage can start from the request, not just the stack.
      Sentry.withScope((scope) => {
        scope.setTag('http.status_code', String(status));
        scope.setContext('request', {
          method: request.method,
          url: safePath,
          headers: { 'user-agent': request.headers?.['user-agent'] },
        });
        Sentry.captureException(exception);
      });
    }

    response.status(status).json({
      statusCode: status,
      ...(code ? { code } : {}),
      timestamp: new Date().toISOString(),
      path: safePath,
      message: messages,
    });
  }
}
