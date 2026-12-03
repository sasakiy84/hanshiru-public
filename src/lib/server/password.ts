import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const parameters = {
  N: 16384,
  r: 8,
  p: 1,
  keyLength: 64,
  maxmem: 64 * 1024 * 1024
} as const;

type ParsedPasswordHash = {
  algorithm: "scrypt";
  N: number;
  r: number;
  p: number;
  keyLength: number;
  salt: Buffer;
  key: Buffer;
};

export function generatePassword(): string {
  return randomBytes(18).toString("base64url");
}

export async function hashPassword(password: string): Promise<string> {
  // salt と scrypt の parameter を hash 文字列に含め、検証時に同じ条件を再現できるようにする。
  const salt = randomBytes(16);
  const key = deriveScryptKey(password, salt, parameters.N, parameters.r, parameters.p, parameters.keyLength);
  return `scrypt$N=${parameters.N},r=${parameters.r},p=${parameters.p},l=${parameters.keyLength}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, passwordHash: string): Promise<{ valid: boolean; needsRehash: boolean }> {
  const parsed = parsePasswordHash(passwordHash);
  if (parsed === null) {
    return { valid: false, needsRehash: false };
  }

  const key = deriveScryptKey(password, parsed.salt, parsed.N, parsed.r, parsed.p, parsed.keyLength);
  const valid = key.length === parsed.key.length && timingSafeEqual(key, parsed.key);
  return { valid, needsRehash: valid && isWeakerThanCurrent(parsed) };
}

function deriveScryptKey(password: string, salt: Buffer, N: number, r: number, p: number, keyLength: number): Buffer {
  return scryptSync(password, salt, keyLength, { N, r, p, maxmem: parameters.maxmem });
}

function parsePasswordHash(passwordHash: string): ParsedPasswordHash | null {
  // 保存済み hash 文字列を分解し、形式や数値が壊れている場合は null で検証失敗にする。
  const [algorithm, parameterText, saltText, keyText] = passwordHash.split("$");
  if (algorithm !== "scrypt" || parameterText === undefined || saltText === undefined || keyText === undefined) {
    return null;
  }

  const parsedParameters = new Map<string, number>();
  for (const part of parameterText.split(",")) {
    const [key, value] = part.split("=");
    const numericValue = Number(value);
    if (key === undefined || !Number.isInteger(numericValue)) {
      return null;
    }
    parsedParameters.set(key, numericValue);
  }

  const N = parsedParameters.get("N");
  const r = parsedParameters.get("r");
  const p = parsedParameters.get("p");
  const keyLength = parsedParameters.get("l");
  if (N === undefined || r === undefined || p === undefined || keyLength === undefined) {
    return null;
  }

  return { algorithm, N, r, p, keyLength, salt: Buffer.from(saltText, "base64url"), key: Buffer.from(keyText, "base64url") };
}

function isWeakerThanCurrent(parsed: ParsedPasswordHash): boolean {
  return parsed.N < parameters.N || parsed.r < parameters.r || parsed.p < parameters.p || parsed.keyLength < parameters.keyLength;
}
