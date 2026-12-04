import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadEnvConfig } from '../src/config/env.js';
import {
  addSecondsSaoPauloIso,
  isTimestampAfter,
  nowSaoPauloIso,
  toSaoPauloIso,
} from '../src/shared/time.js';
import {
  conflictError,
  isAppError,
  notFoundError,
  validationError,
} from '../src/shared/errors.js';

describe('shared foundation', () => {
  it('formats timestamps in America/Sao_Paulo timezone (-03:00)', () => {
    const fixed = new Date('2026-06-15T15:30:45.123Z');
    const formatted = toSaoPauloIso(fixed);
    assert.equal(formatted, '2026-06-15T12:30:45.123-03:00');

    const later = addSecondsSaoPauloIso(fixed, 900);
    assert.equal(isTimestampAfter(later, formatted), true);
    assert.match(nowSaoPauloIso(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}-03:00$/);
  });

  it('creates immutable AppError values without classes', () => {
    const err = validationError('Invalid payload', [
      { path: 'email', code: 'invalid_email', message: 'Must be valid email' },
    ]);
    assert.equal(isAppError(err), true);
    assert.equal(err.statusCode, 400);
    assert.equal(notFoundError().statusCode, 404);
    assert.equal(conflictError('dup').statusCode, 409);
    assert.equal(isAppError(new Error('nope')), false);
  });

  it('loads env config with defaults in development and throws in production if secrets missing', () => {
    const dev = loadEnvConfig({});
    assert.equal(dev.port, 3000);
    assert.equal(dev.cookieSameSite, 'Lax');

    assert.throws(() => loadEnvConfig({ NODE_ENV: 'production' }), /JWT_SECRET|PASSWORD_PEPPER/);
  });
});
