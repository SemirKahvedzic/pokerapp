import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { Prisma } from '@/generated/prisma/client';

import { getActor, type AuthenticatedActor } from './actor';
import {
  AppError,
  BadRequestError,
  ConflictError,
  NotFoundError,
  RateLimitError,
  UnauthorizedError,
  ValidationError,
  isAppError,
  toErrorResponseBody,
  type FieldIssue,
} from './errors';
import { consumeRateLimit, type RateLimitRule } from './rate-limit';

/**
 * The single entry point for every API route.
 *
 * Each handler gets validated input, a resolved caller and a guaranteed error
 * contract, so route files contain only "authorize, call a service, return".
 * Nothing else is allowed to construct an error response, which is what keeps
 * stack traces out of client payloads.
 */

export type AuthMode = 'required' | 'optional' | 'public';

type ActorFor<M extends AuthMode> = M extends 'required'
  ? AuthenticatedActor
  : M extends 'optional'
    ? AuthenticatedActor | null
    : null;

export interface RouteHandlerContext<TBody, TQuery, TParams, TActor> {
  readonly request: NextRequest;
  readonly body: TBody;
  readonly query: TQuery;
  readonly params: TParams;
  readonly actor: TActor;
  readonly clientIp: string;
}

export interface RouteConfig<M extends AuthMode, TBody, TQuery, TParams, TResult> {
  readonly auth: M;
  readonly body?: z.ZodType<TBody>;
  readonly query?: z.ZodType<TQuery>;
  readonly params?: z.ZodType<TParams>;
  readonly rateLimit?: { readonly name: string; readonly rule: RateLimitRule };
  /** Success status for a plain data result. Defaults to 200. */
  readonly status?: number;
  readonly handler: (
    ctx: RouteHandlerContext<TBody, TQuery, TParams, ActorFor<M>>,
  ) => Promise<TResult>;
}

/** What Next.js passes as the second argument to a route handler. */
interface NextRouteContext {
  params: Promise<Record<string, string | string[]>>;
}

export type NextRouteHandler = (
  request: NextRequest,
  context: NextRouteContext,
) => Promise<Response>;

export function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip') ?? 'unknown';
}

function searchParamsToObject(params: URLSearchParams): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    result[key] = values.length > 1 ? values : values[0];
  }
  return result;
}

function toFieldIssues(error: z.ZodError): FieldIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

function parseWith<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ValidationError(toFieldIssues(parsed.error));
  return parsed.data;
}

/**
 * Translate anything thrown below the API boundary into a safe response.
 *
 * Unknown errors deliberately collapse to a generic 500: the real message is
 * logged server-side, never returned, because it can contain table names,
 * file paths or fragments of a query.
 */
export function toErrorResponse(error: unknown): NextResponse {
  if (isAppError(error)) {
    const headers =
      error instanceof RateLimitError
        ? { 'Retry-After': String(error.retryAfterSeconds) }
        : undefined;

    return NextResponse.json(toErrorResponseBody(error), {
      status: error.status,
      ...(headers ? { headers } : {}),
    });
  }

  if (error instanceof z.ZodError) {
    const validation = new ValidationError(toFieldIssues(error));
    return NextResponse.json(toErrorResponseBody(validation), {
      status: validation.status,
    });
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const mapped = mapPrismaError(error);
    if (mapped) {
      return NextResponse.json(toErrorResponseBody(mapped), { status: mapped.status });
    }
  }

  console.error('Unhandled API error', error);
  const internal = new AppError(
    'INTERNAL',
    500,
    'Something went wrong on our end. Please try again.',
  );
  return NextResponse.json(toErrorResponseBody(internal), { status: 500 });
}

function mapPrismaError(error: Prisma.PrismaClientKnownRequestError): AppError | null {
  switch (error.code) {
    case 'P2002':
      return new ConflictError('That already exists.');
    case 'P2025':
      return new NotFoundError();
    case 'P2003':
      return new BadRequestError('That referenced record does not exist.');
    default:
      return null;
  }
}

export function route<
  M extends AuthMode,
  TBody = undefined,
  TQuery = undefined,
  TParams = Record<string, never>,
  TResult = unknown,
>(config: RouteConfig<M, TBody, TQuery, TParams, TResult>): NextRouteHandler {
  return async (request, context) => {
    try {
      const rawParams = await context.params;

      const params = config.params
        ? parseWith(config.params, rawParams)
        : (rawParams as TParams);

      const query = config.query
        ? parseWith(config.query, searchParamsToObject(request.nextUrl.searchParams))
        : (undefined as TQuery);

      let body = undefined as TBody;
      if (config.body) {
        let raw: unknown;
        try {
          raw = await request.json();
        } catch {
          throw new BadRequestError('Expected a JSON request body.');
        }
        body = parseWith(config.body, raw);
      }

      const actor = config.auth === 'public' ? null : await getActor();
      if (config.auth === 'required' && actor === null) {
        throw new UnauthorizedError();
      }

      const clientIp = getClientIp(request);

      if (config.rateLimit) {
        // Prefer identity over IP: several colleagues behind one office NAT
        // should not exhaust each other's budget.
        const subject = actor?.id ?? clientIp;
        const result = await consumeRateLimit(
          `${config.rateLimit.name}:${subject}`,
          config.rateLimit.rule,
        );
        if (!result.allowed) throw new RateLimitError(result.retryAfterSeconds);
      }

      const result = await config.handler({
        request,
        body,
        query,
        params,
        actor: actor as ActorFor<M>,
        clientIp,
      });

      // Handlers that need full control (SSE, file downloads) return a Response.
      if (result instanceof Response) return result;

      if (result === undefined || result === null) {
        return new NextResponse(null, { status: config.status ?? 204 });
      }

      return NextResponse.json(result, { status: config.status ?? 200 });
    } catch (error) {
      return toErrorResponse(error);
    }
  };
}
