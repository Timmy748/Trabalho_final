import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, scrypt } from 'node:crypto';
import {
  createPasswordHasherAdapter,
  normalizePassword,
  parsePhc,
  serializePhc,
  type PhcParts,
} from '../src/adapters/password-hasher.ts';

const TEST_PEPPER = 'unit-test-pepper-secret-value';

describe('PasswordHasherAdapter', () => {
  it('generates unique 16-byte salts per hash of the same password in scrypt PHC format', async () => {
    const hasher = createPasswordHasherAdapter({
      pepper: TEST_PEPPER,
      cost: 1024,
      blockSize: 8,
      parallelization: 1,
    });

    const firstHash = await hasher.hash('StrongPassword!2026');
    const secondHash = await hasher.hash('StrongPassword!2026');

    assert.notEqual(firstHash, secondHash);
    assert.match(firstHash, /^\$scrypt\$v=1\$ln=10,r=8,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);

    const parsedFirst = parsePhc(firstHash);
    const parsedSecond = parsePhc(secondHash);

    assert.equal(parsedFirst.algorithm, 'scrypt');
    assert.equal(parsedFirst.version, 1);
    assert.deepEqual(parsedFirst.params, { ln: 10, r: 8, p: 1 });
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
      cost: 1024,
      blockSize: 8,
      parallelization: 1,
    });

    const precomposedHash = await hasher.hash('caf\u00e9-secret');
    assert.equal(await hasher.verify('cafe\u0301-secret', precomposedHash), true);

    const fullwidthHash = await hasher.hash('\uff30\uff41\uff53\uff53\uff11\uff12\uff13');
    assert.equal(await hasher.verify('Pass123', fullwidthHash), true);
  });

  it('enforces the configured pepper so hashes fail verification under a different pepper', async () => {
    const hasherAlpha = createPasswordHasherAdapter({
      pepper: 'pepper-alpha',
      cost: 1024,
      blockSize: 8,
      parallelization: 1,
    });
    const hasherBeta = createPasswordHasherAdapter({
      pepper: 'pepper-beta',
      cost: 1024,
      blockSize: 8,
      parallelization: 1,
    });

    const stored = await hasherAlpha.hash('MySecretPhrase#42');

    assert.equal(await hasherAlpha.verify('MySecretPhrase#42', stored), true);
    assert.equal(await hasherBeta.verify('MySecretPhrase#42', stored), false);
  });

  it('supports PHC parse/serialize round-trips and validates malformed PHC inputs', () => {
    const parts: PhcParts = {
      algorithm: 'scrypt',
      version: 1,
      params: { ln: 14, r: 8, p: 1 },
      salt: Buffer.from('0123456789abcdef', 'utf8'),
      hash: Buffer.from('fedcba98765432100123456789abcdef', 'utf8'),
    };

    const serialized = serializePhc(parts);
    const parsed = parsePhc(serialized);

    assert.equal(serializePhc(parsed), serialized);
    assert.equal(parsed.algorithm, 'scrypt');
    assert.equal(parsed.version, 1);
    assert.deepEqual(parsed.params, { ln: 14, r: 8, p: 1 });
    assert.equal(parsed.salt.equals(parts.salt), true);
    assert.equal(parsed.hash.equals(parts.hash), true);

    const malformedInputs = [
      '',
      'scrypt$v=1$ln=10,r=8,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$scrypt$v=1$ln=10,r=8,p=1$c29tZXNhbHR2YWx1ZQ',
      '$scrypt$v=1$ln=10,r=8,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ$extra',
      '$scrypt$v=1$ln=10,r=8,p=1$c29tZXNhbHQ=$c29tZWhhc2g=',
      '$scrypt$v=1$ln=-1,r=8,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$scrypt$v=1$ln=10,ln=12$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$scrypt$v=1$__proto__=1,ln=10,r=8,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$scrypt$badver$ln=10,r=8,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$scrypt$v=1$ln=10,r=8,p=1$not valid b64!$c29tZWhhc2h2YWx1ZQ',
    ];

    for (const bad of malformedInputs) {
      assert.throws(() => parsePhc(bad));
    }
  });

  it('verifies hashes generated with older scrypt parameters when adapter defaults evolve', async () => {
    const legacyHasher = createPasswordHasherAdapter({
      pepper: TEST_PEPPER,
      cost: 1024,
      blockSize: 8,
      parallelization: 1,
      hashLength: 32,
    });
    const upgradedHasher = createPasswordHasherAdapter({
      pepper: TEST_PEPPER,
      cost: 16384,
      blockSize: 8,
      parallelization: 1,
      hashLength: 32,
    });

    const legacyStored = await legacyHasher.hash('LegacyUserPass!1');
    const upgradedStored = await upgradedHasher.hash('UpgradedUserPass!2');

    assert.equal(await upgradedHasher.verify('LegacyUserPass!1', legacyStored), true);
    assert.equal(await upgradedHasher.verify('UpgradedUserPass!2', upgradedStored), true);
    assert.equal(await upgradedHasher.verify('WrongPass', legacyStored), false);
  });

  it('verifies versionless scrypt PHC strings as well as versioned ones', async () => {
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
      cost: 1024,
      blockSize: 8,
      parallelization: 1,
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
      '$scrypt$v=99$ln=10,r=8,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$bcrypt$v=2$r=10$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$scrypt$v=1$ln=0,r=8,p=1$c29tZXNhbHR2YWx1ZQ$c29tZWhhc2h2YWx1ZQ',
      '$scrypt$v=1$ln=10,r=8,p=1$c2hvcnQ$c29tZWhhc2h2YWx1ZQ',
      '$scrypt$v=1$ln=10,r=8,p=1$c29tZXNhbHR2YWx1ZQ$YWI',
      validHash.slice(0, -1),
      `${validHash.slice(0, -4)}AAAA`,
      tamperedDigest,
    ];

    for (const candidate of invalidCases) {
      assert.equal(await hasher.verify('TamperTest!123', candidate), false);
    }
  });

  it('rejects invalid adapter configuration options up front', () => {
    assert.throws(() => createPasswordHasherAdapter({ pepper: TEST_PEPPER, cost: 0 }));
    assert.throws(() => createPasswordHasherAdapter({ pepper: TEST_PEPPER, cost: 1000 }));
    assert.throws(() => createPasswordHasherAdapter({ pepper: TEST_PEPPER, blockSize: 0 }));
    assert.throws(() => createPasswordHasherAdapter({ pepper: TEST_PEPPER, parallelization: 0 }));
    assert.throws(() => createPasswordHasherAdapter({ pepper: TEST_PEPPER, hashLength: 3 }));
  });
});
