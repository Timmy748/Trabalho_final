import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Socket, type AddressInfo } from 'node:net';
import {
  addRoute,
  composeMiddlewares,
  createRequestListener,
  createRouter,
  del,
  get,
  head,
  options,
  patch,
  post,
  put,
  type Middleware,
  type Router,
} from '../src/core/router/router.ts';
import {
  arrayOf,
  numberField,
  optional,
  schema,
  stringField,
} from '../src/core/schema/index.ts';
import { conflictError, unauthorizedError } from '../src/shared/errors.ts';

interface TestServer {
  readonly baseUrl: string;
  readonly close: () => Promise<void>;
}

interface ErrorResponsePayload {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: readonly { readonly path: string }[];
    readonly stack?: string;
  };
}

const startTestServer = async (router: Router): Promise<TestServer> => {
  const server = http.createServer(createRequestListener(router));
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err !== undefined) {
            reject(err);
            return;
          }
          resolve();
        });
      }),
  };
};

interface AuthState {
  readonly auth: {
    readonly userId: number;
    readonly role: string;
  };
}

describe('HTTP router & middlewares', () => {
  it('keeps router immutable across route additions', () => {
    const r0 = createRouter();
    const r1 = get(r0, '/health', {
      handler: () => ({ status: 200, body: { ok: true } }),
    });
    const r2 = post(r1, '/items', {
      handler: () => ({ status: 201, body: { created: true } }),
    });

    assert.notEqual(r0, r1);
    assert.notEqual(r1, r2);
    assert.equal(Object.isFrozen(r0), true);
    assert.equal(Object.isFrozen(r2), true);
  });

  it('resolves static vs dynamic routes with schema-coerced params, query, and body', async () => {
    const userParamsSchema = schema({
      id: numberField({ coerce: true, int: true, positive: true }),
    });

    const listQuerySchema = schema({
      search: optional(stringField({ trim: true })),
      page: optional(numberField({ coerce: true, int: true, positive: true })),
      tags: optional(arrayOf(stringField())),
    });

    const createCourseSchema = schema({
      title: stringField({ trim: true, nonEmpty: true, minLength: 3 }),
      durationSeconds: numberField({ int: true, min: 1 }),
    });

    let router = createRouter();
    router = get(router, '/users/me', {
      handler: () => ({
        status: 200,
        body: { scope: 'me' },
      }),
    });
    router = get(router, '/users/:id', {
      paramsSchema: userParamsSchema,
      handler: (ctx) => {
        const numericId: number = ctx.params.id;
        return {
          status: 200,
          body: { userId: numericId, type: typeof numericId },
        };
      },
    });
    router = get(router, '/courses', {
      querySchema: listQuerySchema,
      handler: (ctx) => ({
        status: 200,
        body: {
          search: ctx.query.search,
          page: ctx.query.page,
          tags: ctx.query.tags,
        },
      }),
    });
    router = post(router, '/courses', {
      bodySchema: createCourseSchema,
      handler: (ctx) => ({
        status: 201,
        headers: { 'X-Custom': 'created' },
        cookies: ['session=abc; HttpOnly; Path=/', 'theme=dark; Path=/'],
        body: {
          title: ctx.body.title,
          durationSeconds: ctx.body.durationSeconds,
        },
      }),
    });
    router = patch(router, '/courses/:id', {
      paramsSchema: userParamsSchema,
      handler: (ctx) => ({ status: 200, body: { patched: ctx.params.id } }),
    });
    router = put(router, '/courses/:id', {
      paramsSchema: userParamsSchema,
      handler: (ctx) => ({ status: 200, body: { put: ctx.params.id } }),
    });
    router = del(router, '/courses/:id', {
      paramsSchema: userParamsSchema,
      handler: () => undefined,
    });
    router = head(router, '/health', {
      handler: () => ({ status: 200 }),
    });
    router = options(router, '/health', {
      handler: () => ({ status: 204 }),
    });

    const server = await startTestServer(router);
    try {
      // Static priority over :id
      const meRes = await fetch(`${server.baseUrl}/users/me`);
      assert.equal(meRes.status, 200);
      assert.deepEqual(await meRes.json(), { scope: 'me' });

      // Coerced numeric param
      const userRes = await fetch(`${server.baseUrl}/users/42`);
      assert.equal(userRes.status, 200);
      assert.deepEqual(await userRes.json(), { userId: 42, type: 'number' });

      // Invalid numeric param -> 400 VALIDATION_ERROR
      const badParamRes = await fetch(`${server.baseUrl}/users/abc`);
      assert.equal(badParamRes.status, 400);
      const badParamJson = (await badParamRes.json()) as ErrorResponsePayload;
      assert.equal(badParamJson.error.code, 'VALIDATION_ERROR');
      assert.equal(badParamJson.error.details?.[0]?.path, 'id');

      // Query parsing with single + repeated keys
      const queryRes = await fetch(
        `${server.baseUrl}/courses?search=%20ts%20&page=2&tags=node&tags=sqlite`,
      );
      assert.equal(queryRes.status, 200);
      assert.deepEqual(await queryRes.json(), {
        search: 'ts',
        page: 2,
        tags: ['node', 'sqlite'],
      });

      // Body validation + custom headers + Set-Cookie array
      const createRes = await fetch(`${server.baseUrl}/courses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '  TypeScript Pro  ', durationSeconds: 120 }),
      });
      assert.equal(createRes.status, 201);
      assert.equal(createRes.headers.get('x-custom'), 'created');
      assert.deepEqual(createRes.headers.getSetCookie(), [
        'session=abc; HttpOnly; Path=/',
        'theme=dark; Path=/',
      ]);
      assert.deepEqual(await createRes.json(), {
        title: 'TypeScript Pro',
        durationSeconds: 120,
      });

      // Invalid body -> 400 VALIDATION_ERROR with details
      const invalidBodyRes = await fetch(`${server.baseUrl}/courses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'A', durationSeconds: 0 }),
      });
      assert.equal(invalidBodyRes.status, 400);
      const invalidBodyJson = (await invalidBodyRes.json()) as ErrorResponsePayload;
      assert.equal(invalidBodyJson.error.code, 'VALIDATION_ERROR');
      assert.equal(invalidBodyJson.error.details?.length, 2);

      // PATCH / PUT / DELETE / HEAD / OPTIONS
      const patchRes = await fetch(`${server.baseUrl}/courses/7`, { method: 'PATCH' });
      assert.equal(patchRes.status, 200);
      assert.deepEqual(await patchRes.json(), { patched: 7 });

      const putRes = await fetch(`${server.baseUrl}/courses/7`, { method: 'PUT' });
      assert.equal(putRes.status, 200);
      assert.deepEqual(await putRes.json(), { put: 7 });

      const delRes = await fetch(`${server.baseUrl}/courses/7`, { method: 'DELETE' });
      assert.equal(delRes.status, 204);

      const headRes = await fetch(`${server.baseUrl}/health`, { method: 'HEAD' });
      assert.equal(headRes.status, 200);

      const optRes = await fetch(`${server.baseUrl}/health`, { method: 'OPTIONS' });
      assert.equal(optRes.status, 204);
    } finally {
      await server.close();
    }
  });

  it('returns 404 Not Found vs 405 Method Not Allowed with sorted Allow header', async () => {
    let router = createRouter();
    router = get(router, '/courses/:slug', {
      handler: (ctx) => ({ status: 200, body: { slug: ctx.params.slug } }),
    });
    router = post(router, '/courses/:slug', {
      handler: () => ({ status: 201 }),
    });
    router = del(router, '/courses/:slug', {
      handler: () => ({ status: 204 }),
    });

    const server = await startTestServer(router);
    try {
      const notFoundRes = await fetch(`${server.baseUrl}/non-existent/path`);
      assert.equal(notFoundRes.status, 404);
      const notFoundBody = (await notFoundRes.json()) as ErrorResponsePayload;
      assert.equal(notFoundBody.error.code, 'NOT_FOUND');

      const methodNotAllowedRes = await fetch(`${server.baseUrl}/courses/ts-101`, {
        method: 'PATCH',
      });
      assert.equal(methodNotAllowedRes.status, 405);
      assert.equal(methodNotAllowedRes.headers.get('allow'), 'DELETE, GET, POST');
      const mnaBody = (await methodNotAllowedRes.json()) as ErrorResponsePayload;
      assert.equal(mnaBody.error.code, 'METHOD_NOT_ALLOWED');
    } finally {
      await server.close();
    }
  });

  it('enforces JSON body size limit (413) and rejects malformed JSON (400)', async () => {
    const router = post(createRouter({ maxJsonBodyBytes: 32 }), '/payload', {
      handler: (ctx) => ({ status: 200, body: ctx.body }),
    });

    const server = await startTestServer(router);
    try {
      const invalidJsonRes = await fetch(`${server.baseUrl}/payload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid-json',
      });
      assert.equal(invalidJsonRes.status, 400);
      const invalidBody = (await invalidJsonRes.json()) as ErrorResponsePayload;
      assert.equal(invalidBody.error.code, 'BAD_REQUEST');

      const tooLargeRes = await fetch(`${server.baseUrl}/payload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: 'x'.repeat(64) }),
      });
      assert.equal(tooLargeRes.status, 413);
      const largeBody = (await tooLargeRes.json()) as ErrorResponsePayload;
      assert.equal(largeBody.error.code, 'PAYLOAD_TOO_LARGE');
    } finally {
      await server.close();
    }
  });

  it('composes global and route middlewares, passes state, handles CORS OPTIONS, and short-circuits 401', async () => {
    const corsMiddleware: Middleware = async (ctx, next) => {
      const corsHeaders = {
        'Access-Control-Allow-Origin': 'http://localhost:5173',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      };

      if (ctx.request.method === 'OPTIONS') {
        return { status: 204, headers: corsHeaders };
      }

      const result = await next({ requestId: 'req-123' });
      if (result === undefined) {
        return { status: 204, headers: corsHeaders };
      }
      return {
        ...result,
        headers: {
          ...corsHeaders,
          ...result.headers,
        },
      };
    };

    const requireAuth: Middleware = (ctx, next) => {
      const authHeader = ctx.request.headers.authorization;
      if (authHeader !== 'Bearer valid-token') {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw unauthorizedError('Missing or invalid bearer token');
      }
      return next({
        auth: { userId: 99, role: 'admin' },
      });
    };

    let router = createRouter({ globalMiddlewares: [corsMiddleware] });
    const idParams = schema({ id: numberField({ coerce: true, int: true }) });

    router = addRoute<
      typeof idParams,
      undefined,
      undefined,
      AuthState & { readonly requestId: string }
    >(router, {
      method: 'GET',
      path: '/admin/items/:id',
      paramsSchema: idParams,
      middlewares: [requireAuth],
      handler: (ctx) => ({
        status: 200,
        body: {
          itemId: ctx.params.id,
          userId: ctx.state.auth.userId,
          role: ctx.state.auth.role,
          requestId: ctx.state.requestId,
        },
      }),
    });

    const server = await startTestServer(router);
    try {
      // Preflight OPTIONS handled by global CORS middleware without 405
      const preflightRes = await fetch(`${server.baseUrl}/admin/items/5`, {
        method: 'OPTIONS',
      });
      assert.equal(preflightRes.status, 204);
      assert.equal(preflightRes.headers.get('access-control-allow-origin'), 'http://localhost:5173');
      assert.equal(preflightRes.headers.get('access-control-allow-credentials'), 'true');

      // Short-circuit 401 when missing token
      const unauthRes = await fetch(`${server.baseUrl}/admin/items/5`);
      assert.equal(unauthRes.status, 401);
      const unauthBody = (await unauthRes.json()) as ErrorResponsePayload;
      assert.equal(unauthBody.error.code, 'UNAUTHORIZED');

      // Success with state propagated from both global & route middlewares
      const okRes = await fetch(`${server.baseUrl}/admin/items/5`, {
        headers: { Authorization: 'Bearer valid-token' },
      });
      assert.equal(okRes.status, 200);
      assert.equal(okRes.headers.get('access-control-allow-origin'), 'http://localhost:5173');
      assert.deepEqual(await okRes.json(), {
        itemId: 5,
        userId: 99,
        role: 'admin',
        requestId: 'req-123',
      });
    } finally {
      await server.close();
    }
  });

  it('supports composeMiddlewares directly in unit tests', async () => {
    const order: readonly string[] = [];
    let recordedOrder = order;

    const mw1: Middleware = async (_ctx, next) => {
      recordedOrder = [...recordedOrder, 'mw1:before'];
      const res = await next({ a: 1 });
      recordedOrder = [...recordedOrder, 'mw1:after'];
      return res;
    };
    const mw2: Middleware = async (_ctx, next) => {
      recordedOrder = [...recordedOrder, 'mw2:before'];
      const res = await next({ b: 2 });
      recordedOrder = [...recordedOrder, 'mw2:after'];
      return res;
    };

    const composed = composeMiddlewares([mw1, mw2], (ctx) => {
      recordedOrder = [...recordedOrder, 'handler'];
      return { status: 200, body: ctx.state };
    });

    const dummySocket = new Socket();
    const dummyReq = new http.IncomingMessage(dummySocket);
    const dummyRes = new http.ServerResponse(dummyReq);

    const result = await composed({
      request: dummyReq,
      response: dummyRes,
      params: {},
      query: {},
      body: undefined,
      state: {},
    });

    dummySocket.destroy();
    assert.deepEqual(recordedOrder, [
      'mw1:before',
      'mw2:before',
      'handler',
      'mw2:after',
      'mw1:after',
    ]);
    assert.deepEqual(result, { status: 200, body: { a: 1, b: 2 } });
  });

  it('supports direct response streaming (void return) and rawBody: true', async () => {
    let router = createRouter();
    router = get(router, '/stream', {
      handler: (ctx) => {
        ctx.response.statusCode = 200;
        ctx.response.setHeader('Content-Type', 'text/plain; charset=utf-8');
        ctx.response.write('chunk-1|');
        ctx.response.end('chunk-2');
      },
    });
    router = post(router, '/raw', {
      rawBody: true,
      handler: async (ctx) => {
        assert.equal(ctx.body, undefined);
        let acc: readonly Buffer[] = [];
        for await (const chunk of ctx.request) {
          acc = [...acc, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)];
        }
        return {
          status: 200,
          body: { rawText: Buffer.concat([...acc]).toString('utf8') },
        };
      },
    });

    const server = await startTestServer(router);
    try {
      const streamRes = await fetch(`${server.baseUrl}/stream`);
      assert.equal(streamRes.status, 200);
      assert.equal(await streamRes.text(), 'chunk-1|chunk-2');

      const rawRes = await fetch(`${server.baseUrl}/raw`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: 'not-json-raw-stream',
      });
      assert.equal(rawRes.status, 200);
      assert.deepEqual(await rawRes.json(), { rawText: 'not-json-raw-stream' });
    } finally {
      await server.close();
    }
  });

  it('maps AppError and hides stack traces on 500 errors in production mode', async () => {
    const prodRouter = get(
      get(createRouter({ isProduction: true }), '/boom', {
        handler: () => {
          throw new Error('Sensitive DB connection string leak');
        },
      }),
      '/conflict',
      {
        handler: () => {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw conflictError('Lesson already exists');
        },
      },
    );

    const devRouter = get(createRouter({ isProduction: false }), '/boom', {
      handler: () => {
        throw new Error('Dev debug failure');
      },
    });

    const prodServer = await startTestServer(prodRouter);
    const devServer = await startTestServer(devRouter);
    try {
      const prodBoom = await fetch(`${prodServer.baseUrl}/boom`);
      assert.equal(prodBoom.status, 500);
      const prodText = await prodBoom.text();
      assert.equal(prodText.includes('Sensitive DB'), false);
      assert.equal(prodText.includes('stack'), false);
      assert.deepEqual(JSON.parse(prodText), {
        error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
      });

      const conflictRes = await fetch(`${prodServer.baseUrl}/conflict`);
      assert.equal(conflictRes.status, 409);
      assert.deepEqual(await conflictRes.json(), {
        error: { code: 'CONFLICT', message: 'Lesson already exists' },
      });

      const devBoom = await fetch(`${devServer.baseUrl}/boom`);
      assert.equal(devBoom.status, 500);
      const devJson = (await devBoom.json()) as ErrorResponsePayload;
      assert.equal(devJson.error.code, 'INTERNAL_ERROR');
      assert.equal(devJson.error.message, 'Dev debug failure');
      assert.equal(typeof devJson.error.stack, 'string');
    } finally {
      await prodServer.close();
      await devServer.close();
    }
  });
});
