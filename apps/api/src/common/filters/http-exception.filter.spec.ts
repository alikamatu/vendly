import {
  ArgumentsHost,
  BadRequestException,
  HttpStatus,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as Sentry from '@sentry/nestjs';
import { AllExceptionsFilter } from './http-exception.filter';

jest.mock('@sentry/nestjs', () => ({
  withScope: jest.fn((cb: (scope: any) => void) =>
    cb({
      setTag: jest.fn(),
      setContext: jest.fn(),
    }),
  ),
  captureException: jest.fn(),
}));

describe('AllExceptionsFilter', () => {
  let filter: AllExceptionsFilter;
  let loggerErrorSpy: jest.SpyInstance;

  function createMockHost(reqOverrides: Record<string, unknown> = {}) {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const response = { status };
    const request = {
      method: 'POST',
      url: '/orders?token=secret123',
      path: '/orders',
      headers: { 'user-agent': 'jest-test' },
      ...reqOverrides,
    };

    const host = {
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => request,
      }),
    } as unknown as ArgumentsHost;

    return { host, status, json, request };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    filter = new AllExceptionsFilter();
    loggerErrorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    loggerErrorSpy.mockRestore();
  });

  it('never leaks raw database/pg Error messages on 500s', () => {
    const { host, status, json } = createMockHost();
    const pgError = new Error(
      'error: duplicate key value violates unique constraint "users_phone_e164_key" on relation "users"',
    );

    filter.catch(pgError, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = json.mock.calls[0][0];
    expect(body.statusCode).toBe(500);
    expect(body.message).toEqual(['Internal server error']);
    expect(JSON.stringify(body)).not.toContain('users_phone_e164_key');
    expect(JSON.stringify(body)).not.toContain('relation');
    expect(loggerErrorSpy).toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(pgError);
  });

  it('never leaks raw PrismaClientValidationError or PrismaClientInitializationError details', () => {
    const { host, status, json } = createMockHost();
    const prismaValidation = new Prisma.PrismaClientValidationError(
      'Invalid `prisma.order.create()` invocation: Unknown argument `secret_col` on model `Order`.',
      { clientVersion: '7.8.0' },
    );

    filter.catch(prismaValidation, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = json.mock.calls[0][0];
    expect(body.message).toEqual(['Internal server error']);
    expect(JSON.stringify(body)).not.toContain('prisma');
    expect(JSON.stringify(body)).not.toContain('secret_col');
    expect(Sentry.captureException).toHaveBeenCalledWith(prismaValidation);
  });

  it('maps Prisma P2002 to 409 Conflict without leaking constraint or table names', () => {
    const { host, status, json } = createMockHost();
    const p2002 = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`email`) in table `users`',
      {
        code: 'P2002',
        clientVersion: '7.8.0',
        meta: { target: ['email'], modelName: 'User' },
      },
    );

    filter.catch(p2002, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    const body = json.mock.calls[0][0];
    expect(body.message).toEqual(['A record with this value already exists.']);
    expect(JSON.stringify(body)).not.toContain('users');
    expect(JSON.stringify(body)).not.toContain('P2002');
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('maps Prisma P2025 to 404 Not Found and P2003 to 400 Bad Request safely', () => {
    const { host: h1, status: s1, json: j1 } = createMockHost();
    filter.catch(
      new Prisma.PrismaClientKnownRequestError(
        'Record to delete does not exist.',
        {
          code: 'P2025',
          clientVersion: '7.8.0',
        },
      ),
      h1,
    );
    expect(s1).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(j1.mock.calls[0][0].message).toEqual([
      'The requested resource was not found.',
    ]);

    const { host: h2, status: s2, json: j2 } = createMockHost();
    filter.catch(
      new Prisma.PrismaClientKnownRequestError(
        'Foreign key constraint failed on the field: `order_id`',
        { code: 'P2003', clientVersion: '7.8.0' },
      ),
      h2,
    );
    expect(s2).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(j2.mock.calls[0][0].message).toEqual([
      'Invalid reference to a related resource.',
    ]);
  });

  it('returns generic 500 for unmapped Prisma known request errors like P2022', () => {
    const { host, status, json } = createMockHost();
    const p2022 = new Prisma.PrismaClientKnownRequestError(
      'The column `users.internal_flag` does not exist in the current database.',
      { code: 'P2022', clientVersion: '7.8.0' },
    );

    filter.catch(p2022, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = json.mock.calls[0][0];
    expect(body.message).toEqual(['Internal server error']);
    expect(JSON.stringify(body)).not.toContain('internal_flag');
    expect(Sentry.captureException).toHaveBeenCalledWith(p2022);
  });

  it('preserves safe 4xx HttpException messages and custom error codes', () => {
    const { host, status, json } = createMockHost();
    const exc = new BadRequestException({
      code: 'STORE_CLOSED',
      message: ['This store is currently closed.'],
    });

    filter.catch(exc, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    const body = json.mock.calls[0][0];
    expect(body.code).toBe('STORE_CLOSED');
    expect(body.message).toEqual(['This store is currently closed.']);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('preserves intentional user-facing 5xx HttpException messages', () => {
    const { host, status, json } = createMockHost();
    const exc = new ServiceUnavailableException(
      'Verndly AI is experiencing high demand right now. Please try again in a moment.',
    );

    filter.catch(exc, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(json.mock.calls[0][0].message).toEqual([
      'Verndly AI is experiencing high demand right now. Please try again in a moment.',
    ]);
  });

  it('scrubs accidental raw Prisma/SQL details even when wrapped in HttpException', () => {
    const { host, status, json } = createMockHost();
    const exc = new InternalServerErrorException(
      'Invalid `prisma.payment.update()` invocation: connect ECONNREFUSED 127.0.0.1:5432',
    );

    filter.catch(exc, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = json.mock.calls[0][0];
    expect(body.message).toEqual(['Internal server error']);
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
    expect(JSON.stringify(body)).not.toContain('prisma');
  });

  it('maps body-parser JSON syntax and payload-too-large errors cleanly', () => {
    const { host: h1, status: s1, json: j1 } = createMockHost();
    filter.catch(
      Object.assign(
        new SyntaxError('Unexpected token } in JSON at position 12'),
        {
          type: 'entity.parse.failed',
        },
      ),
      h1,
    );
    expect(s1).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(j1.mock.calls[0][0].message).toEqual(['Invalid JSON payload.']);

    const { host: h2, status: s2, json: j2 } = createMockHost();
    filter.catch(
      Object.assign(new Error('request entity too large'), {
        type: 'entity.too.large',
      }),
      h2,
    );
    expect(s2).toHaveBeenCalledWith(HttpStatus.PAYLOAD_TOO_LARGE);
    expect(j2.mock.calls[0][0].message).toEqual([
      'Request payload is too large.',
    ]);
  });

  it('strips query parameters from the returned path and Sentry request context', () => {
    const setContext = jest.fn();
    (Sentry.withScope as jest.Mock).mockImplementationOnce((cb: any) =>
      cb({ setTag: jest.fn(), setContext }),
    );
    const { host, json } = createMockHost({
      path: undefined,
      originalUrl: '/auth/oauth/google/callback?code=secret_code&state=abc',
      url: '/auth/oauth/google/callback?code=secret_code&state=abc',
    });

    filter.catch(new Error('boom'), host);

    expect(json.mock.calls[0][0].path).toBe('/auth/oauth/google/callback');
    expect(setContext).toHaveBeenCalledWith(
      'request',
      expect.objectContaining({ url: '/auth/oauth/google/callback' }),
    );
  });
});
