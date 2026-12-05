import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT } from 'jose';
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  createTokenAdapter,
  parseCookies,
  serializeAuthCookies,
  serializeClearAuthCookies,
  serializeCookie,
} from '../src/adapters/token.ts';
import {
  parseCookies as parseCookiesFromModule,
  serializeAuthCookies as serializeAuthCookiesFromModule,
  serializeClearAuthCookies as serializeClearAuthCookiesFromModule,
} from '../src/adapters/cookies.ts';
import type { Result } from '../src/shared/result.ts';

const TEST_SECRET = 'super-secret-hs256-signing-key-for-tests-32bytes';

const expectOk = <T, E>(result: Result<T, E>): T => {
  if (!result.ok) {
    assert.fail(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
  }
  return result.value;
};

const expectErr = <T, E>(result: Result<T, E>): E => {
  if (result.ok) {
    assert.fail(`Expected error result, got ok: ${JSON.stringify(result.value)}`);
  }
  return result.error;
};

describe('TokenAdapter', () => {
  it('signs and verifies an HS256 access token round-trip', async () => {
    const adapter = createTokenAdapter({
      jwtSecret: TEST_SECRET,
      accessTokenTtlSeconds: 900,
    });

    const token = await adapter.signAccessToken({
      sub: 42,
      role: 'student',
      email: 'student@example.com',
    });

    const parts = token.split('.');
    assert.equal(parts.length, 3);
    const header = JSON.parse(Buffer.from(parts[0] ?? '', 'base64url').toString('utf8')) as {
      readonly alg?: unknown;
      readonly typ?: unknown;
    };
    assert.equal(header.alg, 'HS256');
    assert.equal(header.typ, 'JWT');

    const payload = expectOk(await adapter.verifyAccessToken(token));
    assert.equal(payload.sub, 42);
    assert.equal(payload.role, 'student');
    assert.equal(payload.email, 'student@example.com');
    assert.equal(typeof payload.iat, 'number');
    assert.equal(typeof payload.exp, 'number');
    assert.equal((payload.exp ?? 0) - (payload.iat ?? 0), 900);
  });

  it('rejects expired access tokens with UNAUTHORIZED', async () => {
    const adapter = createTokenAdapter({
      jwtSecret: TEST_SECRET,
      accessTokenTtlSeconds: 900,
    });

    const pastIat = Math.floor(Date.now() / 1000) - 120;
    const expiredToken = await adapter.signAccessToken({
      sub: 7,
      role: 'admin',
      email: 'admin@example.com',
      iat: pastIat,
      exp: pastIat + 30,
    });

    const error = expectErr(await adapter.verifyAccessToken(expiredToken));
    assert.equal(error.kind, 'AppError');
    assert.equal(error.code, 'UNAUTHORIZED');
    assert.equal(error.statusCode, 401);
  });

  it('rejects tampered tokens and wrong secrets with UNAUTHORIZED', async () => {
    const adapter = createTokenAdapter({
      jwtSecret: TEST_SECRET,
      accessTokenTtlSeconds: 900,
    });
    const otherAdapter = createTokenAdapter({
      jwtSecret: 'completely-different-secret-key-for-testing',
      accessTokenTtlSeconds: 900,
    });

    const validToken = await adapter.signAccessToken({
      sub: 10,
      role: 'student',
      email: 'user@example.com',
    });

    const wrongSecretErr = expectErr(await otherAdapter.verifyAccessToken(validToken));
    assert.equal(wrongSecretErr.code, 'UNAUTHORIZED');
    assert.equal(wrongSecretErr.statusCode, 401);

    const [headerB64, payloadB64, sigB64] = validToken.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        sub: '10',
        role: 'admin',
        email: 'user@example.com',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 900,
      }),
      'utf8',
    ).toString('base64url');
    const tamperedToken = `${headerB64 ?? ''}.${tamperedPayload}.${sigB64 ?? ''}`;

    const tamperedPayloadErr = expectErr(await adapter.verifyAccessToken(tamperedToken));
    assert.equal(tamperedPayloadErr.code, 'UNAUTHORIZED');
    assert.equal(tamperedPayloadErr.statusCode, 401);

    const tamperedSig = `${(sigB64 ?? '').slice(0, -2)}AA`;
    const tamperedSigToken = `${headerB64 ?? ''}.${payloadB64 ?? ''}.${tamperedSig}`;
    const tamperedSigErr = expectErr(await adapter.verifyAccessToken(tamperedSigToken));
    assert.equal(tamperedSigErr.code, 'UNAUTHORIZED');
    assert.equal(tamperedSigErr.statusCode, 401);

    const emptyErr = expectErr(await adapter.verifyAccessToken('   '));
    assert.equal(emptyErr.code, 'UNAUTHORIZED');

    const malformedErr = expectErr(await adapter.verifyAccessToken('not.a.jwt'));
    assert.equal(malformedErr.code, 'UNAUTHORIZED');
  });

  it('rejects tokens signed with non-HS256 algorithm or missing required claims', async () => {
    const adapter = createTokenAdapter({
      jwtSecret: TEST_SECRET,
      accessTokenTtlSeconds: 900,
    });
    const secretKey = new TextEncoder().encode(TEST_SECRET);

    const hs384Token = await new SignJWT({ role: 'student', email: 'a@b.com' })
      .setProtectedHeader({ alg: 'HS384' })
      .setSubject('1')
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(secretKey);

    const algErr = expectErr(await adapter.verifyAccessToken(hs384Token));
    assert.equal(algErr.code, 'UNAUTHORIZED');

    const missingEmailToken = await new SignJWT({ role: 'student' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('1')
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(secretKey);

    const claimsErr = expectErr(await adapter.verifyAccessToken(missingEmailToken));
    assert.equal(claimsErr.code, 'UNAUTHORIZED');
  });

  it('generates unique opaque refresh tokens and deterministic SHA-256 hashes', () => {
    const adapter = createTokenAdapter({
      jwtSecret: TEST_SECRET,
      accessTokenTtlSeconds: 900,
    });

    const first = adapter.generateRefreshToken();
    const second = adapter.generateRefreshToken();

    assert.notEqual(first.rawToken, second.rawToken);
    assert.notEqual(first.tokenHash, second.tokenHash);
    assert.match(first.rawToken, /^[A-Za-z0-9_-]{40,}$/);
    assert.match(first.tokenHash, /^[a-f0-9]{64}$/);
    assert.equal(adapter.hashRefreshToken(first.rawToken), first.tokenHash);
    assert.equal(adapter.hashRefreshToken(first.rawToken), adapter.hashRefreshToken(first.rawToken));
  });

  it('validates adapter configuration', () => {
    assert.throws(
      () => createTokenAdapter({ jwtSecret: '', accessTokenTtlSeconds: 900 }),
      /jwtSecret/,
    );
    assert.throws(
      () => createTokenAdapter({ jwtSecret: TEST_SECRET, accessTokenTtlSeconds: 0 }),
      /accessTokenTtlSeconds/,
    );
  });
});

describe('Cookie helpers', () => {
  it('re-exports identical helpers from cookies.ts and token.ts', () => {
    assert.equal(parseCookies, parseCookiesFromModule);
    assert.equal(serializeAuthCookies, serializeAuthCookiesFromModule);
    assert.equal(serializeClearAuthCookies, serializeClearAuthCookiesFromModule);
  });

  it('serializes incognito-safe HttpOnly auth cookies for local HTTP and HTTPS production', () => {
    const localCookies = serializeAuthCookies(
      {
        accessToken: 'jwt.access.token',
        refreshToken: 'opaque-refresh-token',
      },
      {
        accessTokenMaxAgeSeconds: 900,
        refreshTokenMaxAgeSeconds: 604800,
        secure: false,
        sameSite: 'Lax',
      },
    );

    assert.equal(localCookies.length, 2);
    assert.equal(
      localCookies[0],
      `${ACCESS_TOKEN_COOKIE}=jwt.access.token; Path=/; HttpOnly; SameSite=Lax; Max-Age=900`,
    );
    assert.equal(
      localCookies[1],
      `${REFRESH_TOKEN_COOKIE}=opaque-refresh-token; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`,
    );

    const prodCookies = serializeAuthCookies(
      {
        accessToken: 'jwt.access.token',
        refreshToken: 'opaque-refresh-token',
      },
      {
        accessTokenMaxAgeSeconds: 900,
        refreshTokenMaxAgeSeconds: 604800,
        secure: true,
        sameSite: 'Strict',
      },
    );

    assert.match(prodCookies[0] ?? '', /; HttpOnly; SameSite=Strict; Secure; Max-Age=900$/);
    assert.match(prodCookies[1] ?? '', /; HttpOnly; SameSite=Strict; Secure; Max-Age=604800$/);
  });

  it('serializes clear auth cookies with Max-Age=0 and empty values', () => {
    const cleared = serializeClearAuthCookies({
      secure: false,
      sameSite: 'Lax',
    });

    assert.equal(cleared.length, 2);
    assert.equal(
      cleared[0],
      `${ACCESS_TOKEN_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    );
    assert.equal(
      cleared[1],
      `${REFRESH_TOKEN_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    );
  });

  it('parses Cookie headers safely including quoted, encoded, and malformed values', () => {
    assert.deepEqual(parseCookies(undefined), {});
    assert.deepEqual(parseCookies('   '), {});

    const parsed = parseCookies(
      'access_token=abc.def.ghi; refresh_token="tok=123%2B456"; badpair; =noname; raw=%E0%A4%A',
    );
    assert.equal(parsed[ACCESS_TOKEN_COOKIE], 'abc.def.ghi');
    assert.equal(parsed[REFRESH_TOKEN_COOKIE], 'tok=123+456');
    assert.equal(parsed.raw, '%E0%A4%A');
    assert.equal(parsed.badpair, undefined);
  });

  it('validates cookie names in serializeCookie', () => {
    assert.throws(() => serializeCookie('bad name', 'value'), /Invalid cookie name/);
    assert.throws(() => serializeCookie('', 'value'), /Invalid cookie name/);
  });
});
