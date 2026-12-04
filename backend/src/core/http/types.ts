import type { IncomingMessage, ServerResponse } from 'node:http';

export const HTTP_METHODS = [
  'GET',
  'POST',
  'PATCH',
  'DELETE',
  'PUT',
  'OPTIONS',
  'HEAD',
] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

export type DefaultParams = Readonly<Record<string, string>>;
export type DefaultQuery = Readonly<Record<string, string | readonly string[]>>;
export type RouteState = Readonly<Record<string, unknown>>;

export interface HttpResponseResult {
  readonly status: number;
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
  readonly cookies?: readonly string[];
}

// Streaming handlers/middlewares write directly to ServerResponse and return void.
// eslint-disable-next-line @typescript-eslint/no-invalid-void-type
export type RouteHandlerResult = HttpResponseResult | void;

export interface RouteContext<
  TParams = DefaultParams,
  TQuery = DefaultQuery,
  TBody = unknown,
  TState = RouteState,
> {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  readonly params: TParams;
  readonly query: TQuery;
  readonly body: TBody;
  readonly state: TState;
}

export type NextMiddleware = (updatedState?: object) => Promise<RouteHandlerResult>;

export type Middleware<
  TState = RouteState,
  TParams = unknown,
  TQuery = unknown,
  TBody = unknown,
> = (
  ctx: RouteContext<TParams, TQuery, TBody, TState>,
  next: NextMiddleware,
) => Promise<RouteHandlerResult> | RouteHandlerResult;

export type RouteHandler<
  TParams = DefaultParams,
  TQuery = DefaultQuery,
  TBody = unknown,
  TState = RouteState,
> = (ctx: RouteContext<TParams, TQuery, TBody, TState>) => Promise<RouteHandlerResult> | RouteHandlerResult;
