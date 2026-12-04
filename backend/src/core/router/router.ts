import type { IncomingMessage, ServerResponse } from 'node:http';
import { methodNotAllowedError, notFoundError } from '../../shared/errors.js';
import { parseRequestUrl, readJsonBody } from '../http/body-parser.js';
import { sendErrorResponse, sendHttpResult } from '../http/response.js';
import {
  HTTP_METHODS,
  type DefaultParams,
  type DefaultQuery,
  type HttpMethod,
  type Middleware,
  type NextMiddleware,
  type RouteContext,
  type RouteHandler,
  type RouteHandlerResult,
  type RouteState,
} from '../http/types.js';
import type { SchemaType } from '../schema/types.js';
import { createRadixTree, insertRoute, matchRoute, type RadixNode } from './radix-tree.js';

export type {
  DefaultParams,
  DefaultQuery,
  HttpMethod,
  HttpResponseResult,
  Middleware,
  NextMiddleware,
  RouteContext,
  RouteHandler,
  RouteHandlerResult,
  RouteState,
} from '../http/types.js';
export { HTTP_METHODS } from '../http/types.js';

export type InferOrDefault<TSchema, TDefault> =
  TSchema extends SchemaType<infer TOutput> ? TOutput : TDefault;

export type RouteMiddleware<TParams, TQuery, TBody, TState> =
  | Middleware<RouteState, TParams, TQuery, TBody>
  | Middleware<TState, TParams, TQuery, TBody>;

export interface RouteDefinition<
  TParamsSchema extends SchemaType<unknown> | undefined = undefined,
  TQuerySchema extends SchemaType<unknown> | undefined = undefined,
  TBodySchema extends SchemaType<unknown> | undefined = undefined,
  TState = RouteState,
> {
  readonly method: HttpMethod;
  readonly path: string;
  readonly paramsSchema?: TParamsSchema;
  readonly querySchema?: TQuerySchema;
  readonly bodySchema?: TBodySchema;
  readonly rawBody?: boolean;
  readonly middlewares?: readonly RouteMiddleware<
    InferOrDefault<TParamsSchema, DefaultParams>,
    InferOrDefault<TQuerySchema, DefaultQuery>,
    InferOrDefault<TBodySchema, unknown>,
    TState
  >[];
  readonly handler: RouteHandler<
    InferOrDefault<TParamsSchema, DefaultParams>,
    InferOrDefault<TQuerySchema, DefaultQuery>,
    InferOrDefault<TBodySchema, unknown>,
    TState
  >;
}

export type MethodRouteOptions<
  TParamsSchema extends SchemaType<unknown> | undefined = undefined,
  TQuerySchema extends SchemaType<unknown> | undefined = undefined,
  TBodySchema extends SchemaType<unknown> | undefined = undefined,
  TState = RouteState,
> = Omit<RouteDefinition<TParamsSchema, TQuerySchema, TBodySchema, TState>, 'method' | 'path'>;

export interface RouterOptions {
  readonly maxJsonBodyBytes?: number;
  readonly isProduction?: boolean;
  readonly globalMiddlewares?: readonly Middleware[];
}

export interface ResolvedRouterOptions {
  readonly maxJsonBodyBytes: number;
  readonly isProduction: boolean;
  readonly globalMiddlewares: readonly Middleware[];
}

type InternalMiddleware = Middleware;
type InternalHandler = RouteHandler<unknown, unknown>;

export interface RegisteredRoute {
  readonly method: HttpMethod;
  readonly path: string;
  readonly rawBody: boolean;
  readonly paramsSchema?: SchemaType<unknown>;
  readonly querySchema?: SchemaType<unknown>;
  readonly bodySchema?: SchemaType<unknown>;
  readonly middlewares: readonly InternalMiddleware[];
  readonly handler: InternalHandler;
}

export type MethodTrees = Readonly<Record<HttpMethod, RadixNode<RegisteredRoute>>>;

export interface Router {
  readonly options: ResolvedRouterOptions;
  readonly trees: MethodTrees;
}

const DEFAULT_MAX_JSON_BODY_BYTES = 1024 * 1024;

const HTTP_METHOD_SET: ReadonlySet<string> = new Set(HTTP_METHODS);

const isHttpMethod = (method: string): method is HttpMethod => HTTP_METHOD_SET.has(method);

const createEmptyTrees = (): MethodTrees =>
  Object.freeze({
    GET: createRadixTree<RegisteredRoute>(),
    POST: createRadixTree<RegisteredRoute>(),
    PATCH: createRadixTree<RegisteredRoute>(),
    DELETE: createRadixTree<RegisteredRoute>(),
    PUT: createRadixTree<RegisteredRoute>(),
    OPTIONS: createRadixTree<RegisteredRoute>(),
    HEAD: createRadixTree<RegisteredRoute>(),
  });

/**
 * Creates a new immutable HTTP Router configured with optional global middlewares,
 * JSON body limit, and production error serialization mode.
 */
export const createRouter = (options?: RouterOptions): Router =>
  Object.freeze({
    options: Object.freeze({
      maxJsonBodyBytes: options?.maxJsonBodyBytes ?? DEFAULT_MAX_JSON_BODY_BYTES,
      isProduction: options?.isProduction ?? false,
      globalMiddlewares: Object.freeze([...(options?.globalMiddlewares ?? [])]),
    }),
    trees: createEmptyTrees(),
  });

/**
 * Composes an ordered list of middlewares around a final route handler.
 * Middlewares can pass partial or complete state updates into next(updatedState).
 */
export const composeMiddlewares = <
  TParams = DefaultParams,
  TQuery = DefaultQuery,
  TBody = unknown,
  TState = RouteState,
>(
  middlewares: readonly RouteMiddleware<TParams, TQuery, TBody, TState>[],
  handler: RouteHandler<TParams, TQuery, TBody, TState>,
): ((ctx: RouteContext<TParams, TQuery, TBody, TState>) => Promise<RouteHandlerResult>) => {
  const dispatch = async (
    index: number,
    currentCtx: RouteContext<TParams, TQuery, TBody, TState>,
  ): Promise<RouteHandlerResult> => {
    const middleware = middlewares[index];
    if (middleware === undefined) {
      return handler(currentCtx);
    }

    const next: NextMiddleware = (updatedState?: object): Promise<RouteHandlerResult> => {
      const nextState =
        updatedState === undefined
          ? currentCtx.state
          : (Object.freeze({
              ...(currentCtx.state as RouteState),
              ...(updatedState as RouteState),
            }) as TState);

      const nextCtx: RouteContext<TParams, TQuery, TBody, TState> = Object.freeze({
        ...currentCtx,
        state: nextState,
      });
      return dispatch(index + 1, nextCtx);
    };

    const typedMiddleware = middleware as Middleware<TState, TParams, TQuery, TBody>;
    return typedMiddleware(currentCtx, next);
  };

  return (ctx: RouteContext<TParams, TQuery, TBody, TState>): Promise<RouteHandlerResult> =>
    dispatch(0, ctx);
};

/**
 * Registers a route definition onto a Router and returns a new immutable Router.
 */
export const addRoute = <
  TParamsSchema extends SchemaType<unknown> | undefined = undefined,
  TQuerySchema extends SchemaType<unknown> | undefined = undefined,
  TBodySchema extends SchemaType<unknown> | undefined = undefined,
  TState = RouteState,
>(
  router: Router,
  definition: RouteDefinition<TParamsSchema, TQuerySchema, TBodySchema, TState>,
): Router => {
  const middlewares: readonly InternalMiddleware[] = Object.freeze(
    (definition.middlewares ?? []).map(
      (
        mw: RouteMiddleware<
          InferOrDefault<TParamsSchema, DefaultParams>,
          InferOrDefault<TQuerySchema, DefaultQuery>,
          InferOrDefault<TBodySchema, unknown>,
          TState
        >,
      ): InternalMiddleware => mw as unknown as InternalMiddleware,
    ),
  );

  const registered: RegisteredRoute = Object.freeze({
    method: definition.method,
    path: definition.path,
    rawBody: definition.rawBody === true,
    middlewares,
    handler: definition.handler as unknown as InternalHandler,
    ...(definition.paramsSchema !== undefined ? { paramsSchema: definition.paramsSchema } : {}),
    ...(definition.querySchema !== undefined ? { querySchema: definition.querySchema } : {}),
    ...(definition.bodySchema !== undefined ? { bodySchema: definition.bodySchema } : {}),
  });

  const updatedTree = insertRoute(router.trees[definition.method], definition.path, registered);
  const updatedTrees: MethodTrees = Object.freeze({
    ...router.trees,
    [definition.method]: updatedTree,
  });

  return Object.freeze({
    options: router.options,
    trees: updatedTrees,
  });
};

export const route = addRoute;

const createMethodAdder =
  (method: HttpMethod) =>
  <
    TParamsSchema extends SchemaType<unknown> | undefined = undefined,
    TQuerySchema extends SchemaType<unknown> | undefined = undefined,
    TBodySchema extends SchemaType<unknown> | undefined = undefined,
    TState = RouteState,
  >(
    router: Router,
    path: string,
    options: MethodRouteOptions<TParamsSchema, TQuerySchema, TBodySchema, TState>,
  ): Router =>
    addRoute(router, {
      ...options,
      method,
      path,
    });

export const get = createMethodAdder('GET');
export const post = createMethodAdder('POST');
export const patch = createMethodAdder('PATCH');
export const del = createMethodAdder('DELETE');
export const put = createMethodAdder('PUT');
export const options = createMethodAdder('OPTIONS');
export const head = createMethodAdder('HEAD');

const findAllowedMethods = (router: Router, pathname: string): readonly HttpMethod[] =>
  HTTP_METHODS.filter(
    (method: HttpMethod): boolean => matchRoute(router.trees[method], pathname).matched,
  ).toSorted();

const createUnmatchedHandler =
  (router: Router, rawMethod: string, pathname: string): InternalHandler =>
  (): never => {
    const allowedMethods = findAllowedMethods(router, pathname);
    if (allowedMethods.length > 0) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw methodNotAllowedError(allowedMethods.join(', '));
    }
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw notFoundError(`Route ${rawMethod} ${pathname} not found`);
  };

const handleMatchedRoute = async (
  router: Router,
  req: IncomingMessage,
  res: ServerResponse,
  registered: RegisteredRoute,
  rawParams: Readonly<Record<string, string>>,
  rawQuery: DefaultQuery,
): Promise<RouteHandlerResult> => {
  const params: unknown =
    registered.paramsSchema !== undefined ? registered.paramsSchema.parse(rawParams) : rawParams;

  const query: unknown =
    registered.querySchema !== undefined ? registered.querySchema.parse(rawQuery) : rawQuery;

  const rawBodyValue: unknown = registered.rawBody
    ? undefined
    : await readJsonBody(req, router.options.maxJsonBodyBytes);

  const body: unknown =
    !registered.rawBody && registered.bodySchema !== undefined
      ? registered.bodySchema.parse(rawBodyValue)
      : rawBodyValue;

  const initialCtx: RouteContext<unknown, unknown> = Object.freeze({
    request: req,
    response: res,
    params,
    query,
    body,
    state: Object.freeze({}),
  });

  const pipeline = composeMiddlewares<unknown, unknown>(
    [...router.options.globalMiddlewares, ...registered.middlewares],
    registered.handler,
  );

  return pipeline(initialCtx);
};

const handleUnmatchedRoute = async (
  router: Router,
  req: IncomingMessage,
  res: ServerResponse,
  rawMethod: string,
  pathname: string,
  rawQuery: DefaultQuery,
): Promise<RouteHandlerResult> => {
  const unmatchedHandler = createUnmatchedHandler(router, rawMethod, pathname);
  if (router.options.globalMiddlewares.length === 0) {
    return unmatchedHandler(
      Object.freeze({
        request: req,
        response: res,
        params: Object.freeze({}),
        query: rawQuery,
        body: undefined,
        state: Object.freeze({}),
      }),
    );
  }

  const initialCtx: RouteContext<unknown, unknown> = Object.freeze({
    request: req,
    response: res,
    params: Object.freeze({}),
    query: rawQuery,
    body: undefined,
    state: Object.freeze({}),
  });

  const pipeline = composeMiddlewares<unknown, unknown>(
    router.options.globalMiddlewares,
    unmatchedHandler,
  );

  return pipeline(initialCtx);
};

const dispatchRequest = async (
  router: Router,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> => {
  try {
    const { pathname, query } = parseRequestUrl(req);
    const rawMethod = (req.method ?? 'GET').toUpperCase();

    const matched = isHttpMethod(rawMethod)
      ? matchRoute(router.trees[rawMethod], pathname)
      : { matched: false as const };

    const result = matched.matched
      ? await handleMatchedRoute(router, req, res, matched.value, matched.params, query)
      : await handleUnmatchedRoute(router, req, res, rawMethod, pathname, query);

    sendHttpResult(res, result);
  } catch (error: unknown) {
    sendErrorResponse(res, error, router.options.isProduction);
  }
};

/**
 * Creates a Node.js http.RequestListener compatible with http.createServer.
 */
export const createRequestListener =
  (router: Router): ((req: IncomingMessage, res: ServerResponse) => void) =>
  (req: IncomingMessage, res: ServerResponse): void => {
    void dispatchRequest(router, req, res);
  };
