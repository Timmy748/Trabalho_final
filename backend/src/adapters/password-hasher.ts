import * as nodeCrypto from 'node:crypto';
import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export type Argon2Variant = 'argon2id' | 'argon2i' | 'argon2d';

export interface PhcParts {
  readonly algorithm: string;
  readonly version?: number | undefined;
  readonly params: Readonly<Record<string, number>>;
  readonly salt: Buffer;
  readonly hash: Buffer;
}

export interface PasswordHasherOptions {
  readonly pepper: string;
  readonly memoryCost?: number | undefined;
  readonly timeCost?: number | undefined;
  readonly parallelism?: number | undefined;
  readonly hashLength?: number | undefined;
}

export interface PasswordHasherAdapter {
  readonly hash: (password: string) => Promise<string>;
  readonly verify: (password: string, storedHash: string) => Promise<boolean>;
}

interface Argon2Parameters {
  readonly message: Buffer;
  readonly nonce: Buffer;
  readonly parallelism: number;
  readonly tagLength: number;
  readonly memory: number;
  readonly passes: number;
}

type Argon2Callback = (error: Error | null, derivedKey: Buffer) => void;
type NativeArgon2Fn = (
  algorithm: Argon2Variant,
  parameters: Argon2Parameters,
  callback: Argon2Callback,
) => void;

const DEFAULT_MEMORY_COST = 19456;
const DEFAULT_TIME_COST = 2;
const DEFAULT_PARALLELISM = 1;
const DEFAULT_HASH_LENGTH = 32;
const SALT_LENGTH_BYTES = 16;
const ARGON2_VERSION = 19;

const ALGORITHM_PATTERN = /^[a-z0-9-]+$/;
const PARAM_KEY_PATTERN = /^[a-z0-9-]+$/;
const NON_NEGATIVE_INT_PATTERN = /^(?:0|[1-9]\d*)$/;
const UNPAD_BASE64_PATTERN = /^[A-Za-z0-9+/]+$/;

const getNativeArgon2 = (): NativeArgon2Fn => {
  const maybeArgon2 = (nodeCrypto as unknown as { readonly argon2?: NativeArgon2Fn }).argon2;
  if (typeof maybeArgon2 !== 'function') {
    throw new Error('Native crypto.argon2 is unavailable in this Node.js runtime');
  }
  return maybeArgon2;
};

const assertPositiveInt = (value: number, name: string): number => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Invalid ${name}: expected positive safe integer, got ${String(value)}`);
  }
  return value;
};

const encodeBase64NoPad = (bytes: Uint8Array): string =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    .toString('base64')
    .replace(/=+$/, '');

const decodeBase64NoPad = (encoded: string, label: string): Buffer => {
  if (!UNPAD_BASE64_PATTERN.test(encoded) || encoded.length % 4 === 1) {
    throw new Error(`Invalid PHC ${label}: malformed unpadded base64`);
  }
  const decoded = Buffer.from(encoded, 'base64');
  if (decoded.length === 0 || encodeBase64NoPad(decoded) !== encoded) {
    throw new Error(`Invalid PHC ${label}: non-canonical base64 encoding`);
  }
  return decoded;
};

const parseNonNegativeInt = (raw: string, label: string): number => {
  if (!NON_NEGATIVE_INT_PATTERN.test(raw)) {
    throw new Error(`Invalid PHC ${label}: expected non-negative integer`);
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Invalid PHC ${label}: integer out of safe range`);
  }
  return parsed;
};

const FORBIDDEN_PARAM_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const getParam = (params: Readonly<Record<string, number>>, key: string): number | undefined =>
  Object.hasOwn(params, key) ? params[key] : undefined;

const parsePhcParams = (rawParams: string): Readonly<Record<string, number>> => {
  if (rawParams.length === 0) {
    throw new Error('Invalid PHC params: empty parameter segment');
  }

  const pairs = rawParams.split(',');
  const entries = pairs.map((pair): readonly [string, number] => {
    const equalsIdx = pair.indexOf('=');
    if (equalsIdx <= 0 || equalsIdx !== pair.lastIndexOf('=')) {
      throw new Error(`Invalid PHC param "${pair}"`);
    }
    const key = pair.slice(0, equalsIdx);
    const valueRaw = pair.slice(equalsIdx + 1);
    if (!PARAM_KEY_PATTERN.test(key) || FORBIDDEN_PARAM_KEYS.has(key)) {
      throw new Error(`Invalid PHC param key "${key}"`);
    }
    return [key, parseNonNegativeInt(valueRaw, `param "${key}"`)];
  });

  const keys = entries.map(([key]) => key);
  if (new Set(keys).size !== keys.length) {
    throw new Error('Invalid PHC params: duplicate parameter keys');
  }

  return Object.freeze(Object.fromEntries(entries));
};

const formatVersionSegment = (version: number | undefined): string => {
  if (version === undefined) {
    return '';
  }
  if (!Number.isSafeInteger(version) || version < 0) {
    throw new Error('Invalid PHC version');
  }
  return `$v=${version}`;
};

const parseVersionSegment = (versionRaw: string | undefined): number | undefined => {
  if (versionRaw === undefined) {
    return undefined;
  }
  if (!versionRaw.startsWith('v=')) {
    throw new Error('Invalid PHC string: expected version segment v=<int>');
  }
  return parseNonNegativeInt(versionRaw.slice(2), 'version');
};

/**
 * Normalizes a raw password with Unicode NFKC so canonically and compatibly
 * equivalent code-point sequences derive identical keys.
 */
export const normalizePassword = (raw: string): string => raw.normalize('NFKC');

/**
 * Cryptographically binds the normalized password to the configured pepper
 * via HMAC-SHA256 prior to key derivation.
 */
const applyPepper = (normalizedPassword: string, pepper: string): Buffer =>
  createHmac('sha256', Buffer.from(pepper, 'utf8'))
    .update(normalizedPassword, 'utf8')
    .digest();

/**
 * Serializes structured PHC components into a canonical PHC string without base64 padding.
 */
export const serializePhc = (parts: PhcParts): string => {
  if (!ALGORITHM_PATTERN.test(parts.algorithm)) {
    throw new Error(`Invalid PHC algorithm "${parts.algorithm}"`);
  }

  const paramEntries = Object.entries(parts.params);
  if (paramEntries.length === 0) {
    throw new Error('Invalid PHC parts: params cannot be empty');
  }

  const formattedParams = paramEntries
    .map(([key, value]) => {
      if (!PARAM_KEY_PATTERN.test(key)) {
        throw new Error(`Invalid PHC param key "${key}"`);
      }
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new Error(`Invalid PHC param value for "${key}"`);
      }
      return `${key}=${value}`;
    })
    .join(',');

  if (parts.salt.length === 0 || parts.hash.length === 0) {
    throw new Error('Invalid PHC parts: salt and hash must be non-empty');
  }

  const versionSegment = formatVersionSegment(parts.version);

  return `$${parts.algorithm}${versionSegment}$${formattedParams}$${encodeBase64NoPad(parts.salt)}$${encodeBase64NoPad(parts.hash)}`;
};

/**
 * Parses and strictly validates a PHC formatted password hash string.
 */
export const parsePhc = (phcString: string): PhcParts => {
  if (typeof phcString !== 'string' || !phcString.startsWith('$') || /\s/.test(phcString)) {
    throw new Error('Invalid PHC string: malformed prefix or whitespace');
  }

  const segments = phcString.slice(1).split('$');
  if (segments.length !== 4 && segments.length !== 5) {
    throw new Error('Invalid PHC string: unexpected segment count');
  }

  const algorithm = segments[0];
  if (algorithm === undefined || !ALGORITHM_PATTERN.test(algorithm)) {
    throw new Error('Invalid PHC string: malformed algorithm');
  }

  const hasVersion = segments.length === 5;
  const versionRaw = hasVersion ? segments[1] : undefined;
  const version = parseVersionSegment(versionRaw);

  const paramsSegment = hasVersion ? segments[2] : segments[1];
  const saltSegment = hasVersion ? segments[3] : segments[2];
  const hashSegment = hasVersion ? segments[4] : segments[3];

  if (paramsSegment === undefined || saltSegment === undefined || hashSegment === undefined) {
    throw new Error('Invalid PHC string: missing required segments');
  }

  const params = parsePhcParams(paramsSegment);
  const salt = decodeBase64NoPad(saltSegment, 'salt');
  const hash = decodeBase64NoPad(hashSegment, 'hash');

  return Object.freeze({
    algorithm,
    ...(version !== undefined ? { version } : {}),
    params,
    salt,
    hash,
  });
};

const deriveArgon2Key = (
  algorithm: Argon2Variant,
  parameters: Argon2Parameters,
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const argon2Fn = getNativeArgon2();
    argon2Fn(algorithm, parameters, (error, derivedKey) => {
      if (error !== null) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });

const deriveScryptKey = (
  secret: Buffer,
  salt: Buffer,
  keylen: number,
  cost: number,
  blockSize: number,
  parallelization: number,
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const maxmem = 128 * cost * blockSize * 2;
    scrypt(
      secret,
      salt,
      keylen,
      { N: cost, r: blockSize, p: parallelization, maxmem },
      (error, derivedKey) => {
        if (error !== null) {
          reject(error);
          return;
        }
        resolve(derivedKey);
      },
    );
  });

const isArgon2Algorithm = (algorithm: string): algorithm is Argon2Variant =>
  algorithm === 'argon2id' || algorithm === 'argon2i' || algorithm === 'argon2d';

const deriveKeyFromParsedPhc = async (
  pepperedSecret: Buffer,
  parsed: PhcParts,
): Promise<Buffer | undefined> => {
  if (isArgon2Algorithm(parsed.algorithm)) {
    if (parsed.version !== undefined && parsed.version !== ARGON2_VERSION) {
      return undefined;
    }

    const memory = getParam(parsed.params, 'm');
    const passes = getParam(parsed.params, 't');
    const parallelism = getParam(parsed.params, 'p');
    if (
      memory === undefined ||
      passes === undefined ||
      parallelism === undefined ||
      parallelism < 1 ||
      passes < 1 ||
      memory < 8 * parallelism ||
      parsed.salt.length < 8 ||
      parsed.hash.length < 4
    ) {
      return undefined;
    }

    return deriveArgon2Key(parsed.algorithm, {
      message: pepperedSecret,
      nonce: parsed.salt,
      memory,
      passes,
      parallelism,
      tagLength: parsed.hash.length,
    });
  }

  if (parsed.algorithm === 'scrypt') {
    const ln = getParam(parsed.params, 'ln');
    const blockSize = getParam(parsed.params, 'r');
    const parallelization = getParam(parsed.params, 'p');
    if (
      ln === undefined ||
      blockSize === undefined ||
      parallelization === undefined ||
      ln < 1 ||
      ln > 30 ||
      blockSize < 1 ||
      parallelization < 1 ||
      parsed.hash.length < 1
    ) {
      return undefined;
    }
    const cost = 2 ** ln;
    return deriveScryptKey(
      pepperedSecret,
      parsed.salt,
      parsed.hash.length,
      cost,
      blockSize,
      parallelization,
    );
  }

  return undefined;
};

/**
 * Creates an immutable functional `PasswordHasherAdapter` using native `node:crypto`
 * (`crypto.argon2` with `argon2id`), per-password 16-byte random salts, NFKC normalization,
 * HMAC-SHA256 pepper binding, and PHC string serialization.
 */
export const createPasswordHasherAdapter = (
  options: PasswordHasherOptions,
): PasswordHasherAdapter => {
  const memoryCost = assertPositiveInt(options.memoryCost ?? DEFAULT_MEMORY_COST, 'memoryCost');
  const timeCost = assertPositiveInt(options.timeCost ?? DEFAULT_TIME_COST, 'timeCost');
  const parallelism = assertPositiveInt(options.parallelism ?? DEFAULT_PARALLELISM, 'parallelism');
  const hashLength = assertPositiveInt(options.hashLength ?? DEFAULT_HASH_LENGTH, 'hashLength');

  if (memoryCost < 8 * parallelism) {
    throw new Error('Invalid memoryCost: must be at least 8 * parallelism');
  }
  if (hashLength < 4) {
    throw new Error('Invalid hashLength: must be at least 4 bytes');
  }

  const pepper = options.pepper;

  const hash = async (password: string): Promise<string> => {
    const normalized = normalizePassword(password);
    const peppered = applyPepper(normalized, pepper);
    const salt = randomBytes(SALT_LENGTH_BYTES);
    const derivedKey = await deriveArgon2Key('argon2id', {
      message: peppered,
      nonce: salt,
      memory: memoryCost,
      passes: timeCost,
      parallelism,
      tagLength: hashLength,
    });

    return serializePhc({
      algorithm: 'argon2id',
      version: ARGON2_VERSION,
      params: { m: memoryCost, t: timeCost, p: parallelism },
      salt,
      hash: derivedKey,
    });
  };

  const verify = async (password: string, storedHash: string): Promise<boolean> => {
    try {
      const parsed = parsePhc(storedHash);
      const normalized = normalizePassword(password);
      const peppered = applyPepper(normalized, pepper);
      const derivedKey = await deriveKeyFromParsedPhc(peppered, parsed);

      if (derivedKey?.length !== parsed.hash.length) {
        return false;
      }

      return timingSafeEqual(derivedKey, parsed.hash);
    } catch {
      return false;
    }
  };

  return Object.freeze({ hash, verify });
};
