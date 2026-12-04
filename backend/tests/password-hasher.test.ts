import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, scrypt } from 'node:crypto';
import {
  createPasswordHasherAdapter,
  normalizePassword,
  parsePhc,
  serializePhc,
  type PhcParts,
} from '../src/adapters/password-hasher.js';

const TEST_PEPPER = 'unit-test-pepper-secret-value';

describe('PasswordHasherAdapter', () => {
  it('generates unique 16-byte salts per hash of the same password in valid PHC format', async () => {
    const hasher = createPasswordHasherAdapter({
      pepper: TEST_PEPPER,
      memoryCost: 8192,
      timeCost: 1,
      parallelism: 1,
    });

    const firstHash = await hasher.hash('StrongPassword!2026');
    const secondHash = await hasher.hash('StrongPassword!2026');

    assert.notEqual(firstHash, secondHash);
    assert.match(firstHash, /^\$argon2id\$v=19\$m=8192,t=1,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);

    const parsedFirst = parsePhc(firstHash);
    const parsedSecond = parsePhc(secondHash);

    assert.equal(parsedFirst.algorithm, 'argon2id');
    assert.equal(parsedFirst.version, 19);
    assert.deepEqual(parsedFirst.params, { m: 8192, t: 1, p: 1 });
    assert.equal(parsedFirst.salt.length, 16);
    assert.equal(parsedFirst.hash.length, 32);
    assert.equal(parsedFirst.salt.equals(parsedSecond.salt), false);

    assert.equal(await hasher.verify('StrongPassword!2026', firstHash), true);
    assert.equal(await hasher.verify('StrongPassword!2026', secondHash), true);
    assert.equal(await hasher.verify('WrongPassword!2026', firstHash), false);
  });

  it('normalizes passwords with NFKC before hashing and verifying', async () => {
    assert.equal(normalizePassword('caf\u00e9'), normalizePassword('cafe\u0301'));
    assert.equal(normalizePassword('\uff30\uff41\uff53\uff53\uff11\uff12\uff13'), 'Pass123');

    const hasher = createPasswordHasherAdapter({
      pepper: TEST_PEPPER,
      memoryCost: 8192,
      timeCost: 1,
      parallelism: 1,
    });

    const precomposedHash = await hasher.hash('caf\u00e9-secret');
    assert.equal(await hasher.verify('cafe\u0301-secret', precomposedHash), true);

    const fullwidthHash = await hasher.hash('\uff30\uff41\uff53\uff53\uff11\uff12\uff13');
    assert.equal(await hasher.verify('Pass123', fullwidthHash), true);
  });

  it('enforces the configured pepper so hashes fail verification under a different pepper', async () => {
    const hasherAlpha = createPasswordHasherAdapter({
      pepper: 'pepper-alpha',
      memoryCost: 8192,
      timeCost: 1,
      parallelism: 1,
    });
    const hasherBeta = createPasswordHasherAdapter({
      pepper: 'pepper-beta',
      memoryCost: 8192,
      timeCost: 1,
      parallelism: 1,
    });

    const stored = await hasherAlpha.hash('MySecretPhrase#42');

    assert.equal(await hasherAlpha.verify('MySecretPhrase#42', stored), true);
    assert.equal(await hasherBeta.verify('MySecretPhrase#42', stored), false);
  });

  it('supports PHC parse/serialize round-trips and validates malformed PHC inputs', () => {
    const parts: PhcParts = {
      algorithm: 'argon2id',
      version: 19,
      params: { m: 19456, t: 2, p: 1 },
      salt: Buffer.from('0123456789abcdef', 'utf8'),
      hash: Buffer.from('fedcba98765432100123456789abcdef', 'utf8'),
    };

    const serialized = serializePhc(parts);
    const parsed = parsePhc(serialized);

    assert.equal(serializePhc(parsed), serialized);
    assert.equal(parsed.algorithm, 'argon2id');
    assert.equal(parsed.version, 19);
    assert.deepEqual(parsed.params, { m: 19456, t: 2, p: 1 });
    assert.equal(parsed.salt.equals(parts.salt), true);
    assert.equal(parsed.hash.equals(parts.hash), true);

    const malformedInputs = [
      '',
      'argon2id$v=19$m=8,t=1,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$argon2id$v=19$m=8,t=1,p=1$c29tZXNhbHR2YWx1ZQ',
      '$argon2id$v=19$m=8,t=1,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ$extra',
      '$argon2id$v=19$m=8,t=1,p=1$c29tZXNhbHQ=$c29tZWhhc2g=',
      '$argon2id$v=19$m=-1,t=1,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$argon2id$v=19$m=8,m=16$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$argon2id$v=19$__proto__=1,m=8,t=1,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$argon2id$badver$m=8,t=1,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$argon2id$v=19$m=8,t=1,p=1$not valid b64!$c29tZWhhc2h2YWx1ZQ',
    ];

    for (const bad of malformedInputs) {
      assert.throws(() => parsePhc(bad));
    }
  });

  it('verifies hashes generated with older parameters when adapter defaults evolve', async () => {
    const legacyHasher = createPasswordHasherAdapter({
      pepper: TEST_PEPPER,
      memoryCost: 8192,
      timeCost: 1,
      parallelism: 1,
      hashLength: 32,
    });
    const upgradedHasher = createPasswordHasherAdapter({
      pepper: TEST_PEPPER,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
      hashLength: 32,
    });

    const legacyStored = await legacyHasher.hash('LegacyUserPass!1');
    const upgradedStored = await upgradedHasher.hash('UpgradedUserPass!2');

    assert.equal(await upgradedHasher.verify('LegacyUserPass!1', legacyStored), true);
    assert.equal(await upgradedHasher.verify('UpgradedUserPass!2', upgradedStored), true);
    assert.equal(await upgradedHasher.verify('WrongPass', legacyStored), false);
  });

  it('verifies scrypt PHC hashes using the stored parameters and pepper', async () => {
    const salt = randomBytes(16);
    const peppered = createHmac('sha256', Buffer.from(TEST_PEPPER, 'utf8'))
      .update(normalizePassword('ScryptPassword!9'), 'utf8')
      .digest();

    const derived = await new Promise<Buffer>((resolve, reject) => {
      scrypt(peppered, salt, 32, { N: 1024, r: 8, p: 1 }, (error, key) => {
        if (error !== null) {
          reject(error);
          return;
        }
        resolve(key);
      });
    });

    const scryptPhc = serializePhc({
      algorithm: 'scrypt',
      params: { ln: 10, r: 8, p: 1 },
      salt,
      hash: derived,
    });

    const hasher = createPasswordHasherAdapter({ pepper: TEST_PEPPER });
    assert.equal(await hasher.verify('ScryptPassword!9', scryptPhc), true);
    assert.equal(await hasher.verify('WrongScryptPass', scryptPhc), false);
  });

  it('returns false safely without throwing on invalid or tampered PHC strings', async () => {
    const hasher = createPasswordHasherAdapter({
      pepper: TEST_PEPPER,
      memoryCost: 8192,
      timeCost: 1,
      parallelism: 1,
    });

    const validHash = await hasher.hash('TamperTest!123');
    const parsedValid = parsePhc(validHash);
    const flippedHashBytes = Buffer.from(parsedValid.hash);
    flippedHashBytes[0] = (flippedHashBytes[0] ?? 0) ^ 0xff;
    const tamperedDigest = serializePhc({
      ...parsedValid,
      hash: flippedHashBytes,
    });

    const invalidCases = [
      '',
      'not-a-phc-string',
      '$argon2id$v=99$m=8192,t=1,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$bcrypt$v=2$r=10$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$argon2id$v=19$m=1,t=1,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$argon2id$v=19$m=8192,t=1,p=1$c2hvcnQ$c29tZWhhc2h2YWx1ZQ',
      '$argon2id$v=19$m=8192,t=1,p=1$c29tZXNhbHR2YWx1ZQ$YWI',
      `${validHash.slice(0, -1)}`,
      `${validHash.slice(0, -4)}AAAA`,
      tamperedDigest,
    ];

    for (const candidate of invalidCases) {
      assert.equal(await hasher.verify('TamperTest!123', candidate), false);
    }
  });

  it('rejects invalid adapter configuration options up front', () => {
    assert.throws(() => createPasswordHasherAdapter({ pepper: TEST_PEPPER, memoryCost: 0 }));
    assert.throws(() => createPasswordHasherAdapter({ pepper: TEST_PEPPER, timeCost: 0 }));
    assert.throws(() => createPasswordHasherAdapter({ pepper: TEST_PEPPER, parallelism: 0 }));
    assert.throws(() => createPasswordHasherAdapter({ pepper: TEST_PEPPER, hashLength: 3 }));
    assert.throws(() =>
      createPasswordHasherAdapter({ pepper: TEST_PEPPER, memoryCost: 4, parallelism: 1 }),
    );
  });
});
