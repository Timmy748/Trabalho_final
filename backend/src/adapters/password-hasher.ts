import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export interface PhcParts {
  readonly algorithm: string;
  readonly version?: number | undefined;
  readonly params: Readonly<Record<string, number>>;
  readonly salt: Buffer;
  readonly hash: Buffer;
}

export interface PasswordHasherOptions {
  readonly pepper: string;
  /** scrypt CPU/memory cost N (must be a power of 2 >= 2, default 16384 = 2^14). */
  readonly cost?: number | undefined;
  /** scrypt block size r (default 8). */
  readonly blockSize?: number | undefined;
  /** scrypt parallelization factor p (default 1). */
  readonly parallelization?: number | undefined;
  /** Derived key length in bytes (default 32). */
  readonly hashLength?: number | undefined;
}

export interface PasswordHasherAdapter {
  readonly hash: (password: string) => Promise<string>;
  readonly verify: (password: string, storedHash: string) => Promise<boolean>;
}

const DEFAULT_SCRYPT_COST = 16384; // 2^14
const DEFAULT_SCRYPT_BLOCK_SIZE = 8;
const DEFAULT_SCRYPT_PARALLELIZATION = 1;
const DEFAULT_HASH_LENGTH = 32;
const SALT_LENGTH_BYTES = 16;
const SCRYPT_PHC_VERSION = 1;

const ALGORITHM_PATTERN = /^[a-z0-9-]+$/;
const PARAM_KEY_PATTERN = /^[a-z0-9-]+$/;
const NON_NEGATIVE_INT_PATTERN = /^(?:0|[1-9]\d*)$/;
const UNPAD_BASE64_PATTERN = /^[A-Za-z0-9+/]+$/;

const assertPositiveInt = (value: number, name: string): number => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Invalid ${name}: expected positive safe integer, got ${String(value)}`);
  }
  return value;
};

const computeLog2Cost = (cost: number): number => {
  assertPositiveInt(cost, 'cost');
  if (cost < 2 || (cost & (cost - 1)) !== 0) {
    throw new Error(`Invalid cost: must be a power of 2 >= 2, got ${String(cost)}`);
  }
  return Math.log2(cost);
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
 * via HMAC-SHA256 prior to scrypt key derivation.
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

const deriveKeyFromParsedPhc = async (
  pepperedSecret: Buffer,
  parsed: PhcParts,
): Promise<Buffer | undefined> => {
  if (parsed.algorithm !== 'scrypt') {
    return undefined;
  }
  if (parsed.version !== undefined && parsed.version !== SCRYPT_PHC_VERSION) {
    return undefined;
  }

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
    parsed.salt.length < 8 ||
    parsed.hash.length < 4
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
};

/**
 * Creates an immutable functional `PasswordHasherAdapter` using native `node:crypto`
 * `scrypt`, per-password 16-byte random salts, Unicode NFKC normalization,
 * HMAC-SHA256 pepper binding, and PHC-formatted serialization (`$scrypt$v=1$ln=...,r=...,p=...$salt$hash`).
 */
export const createPasswordHasherAdapter = (
  options: PasswordHasherOptions,
): PasswordHasherAdapter => {
  const cost = options.cost ?? DEFAULT_SCRYPT_COST;
  const logCost = computeLog2Cost(cost);
  const blockSize = assertPositiveInt(
    options.blockSize ?? DEFAULT_SCRYPT_BLOCK_SIZE,
    'blockSize',
  );
  const parallelization = assertPositiveInt(
    options.parallelization ?? DEFAULT_SCRYPT_PARALLELIZATION,
    'parallelization',
  );
  const hashLength = assertPositiveInt(options.hashLength ?? DEFAULT_HASH_LENGTH, 'hashLength');

  if (hashLength < 4) {
    throw new Error('Invalid hashLength: must be at least 4 bytes');
  }

  const pepper = options.pepper;

  const hash = async (password: string): Promise<string> => {
    const normalized = normalizePassword(password);
    const peppered = applyPepper(normalized, pepper);
    const salt = randomBytes(SALT_LENGTH_BYTES);
    const derivedKey = await deriveScryptKey(
      peppered,
      salt,
      hashLength,
      cost,
      blockSize,
      parallelization,
    );

    return serializePhc({
      algorithm: 'scrypt',
      version: SCRYPT_PHC_VERSION,
      params: { ln: logCost, r: blockSize, p: parallelization },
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
