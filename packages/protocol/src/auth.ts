/**
 * Utilidades criptográficas WebCrypto (Ed25519 JWT EdDSA, SHA-256 y hashing de contraseñas PBKDF2)
 * 100% portables entre Node.js 22/24/26, Cloudflare Workers y navegadores modernos.
 */

import type { AuthJwtClaims, AuthTokenType } from './types.js';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength)));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    hex += (bytes[i] ?? 0).toString(16).padStart(2, '0');
  }
  return hex;
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? textEncoder.encode(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
  return bytesToHex(new Uint8Array(digest));
}

export function randomHex(byteCount: number = 16): string {
  const buf = new Uint8Array(byteCount);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export async function generateEd25519KeyPair(): Promise<CryptoKeyPair> {
  return (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
}

export async function exportPublicJwk(publicKey: CryptoKey): Promise<JsonWebKey> {
  return await crypto.subtle.exportKey('jwk', publicKey);
}

export async function exportPrivateJwk(privateKey: CryptoKey): Promise<JsonWebKey> {
  return await crypto.subtle.exportKey('jwk', privateKey);
}

export async function importPublicJwk(jwk: JsonWebKey): Promise<CryptoKey> {
  return await crypto.subtle.importKey('jwk', jwk, { name: 'Ed25519' }, true, ['verify']);
}

export async function importPrivateJwk(jwk: JsonWebKey): Promise<CryptoKey> {
  return await crypto.subtle.importKey('jwk', jwk, { name: 'Ed25519' }, true, ['sign']);
}

export async function signAuthJwt(
  claims: Omit<AuthJwtClaims, 'iat' | 'exp' | 'iss'>,
  privateKey: CryptoKey,
  options: { issuer?: string; ttlSeconds?: number } = {}
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const resolvedType: AuthTokenType =
    claims.tokenType ?? (claims.projects ? 'project_access' : 'user_session');
  const fullClaims: AuthJwtClaims = {
    ...claims,
    tokenType: resolvedType,
    iat: now,
    exp: now + (options.ttlSeconds ?? 60 * 60 * 12),
    iss: options.issuer ?? 'texmesh-edge',
  };

  const headerB64 = bytesToBase64Url(textEncoder.encode(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })));
  const payloadB64 = bytesToBase64Url(textEncoder.encode(JSON.stringify(fullClaims)));
  const signingInput = textEncoder.encode(`${headerB64}.${payloadB64}`);
  const signature = new Uint8Array(
    await crypto.subtle.sign('Ed25519', privateKey, toArrayBuffer(signingInput))
  );
  return `${headerB64}.${payloadB64}.${bytesToBase64Url(signature)}`;
}

export async function verifyAuthJwt(
  token: string,
  publicKey: CryptoKey,
  options: {
    nowSeconds?: number;
    clockSkewSeconds?: number;
    expectedIssuer?: string | readonly string[];
    allowedTokenTypes?: readonly AuthTokenType[];
  } = {}
): Promise<AuthJwtClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('[TeXMesh Auth] JWT malformado');
  }
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  const header = JSON.parse(textDecoder.decode(base64UrlToBytes(headerB64))) as { alg?: string };
  if (header.alg !== 'EdDSA') {
    throw new Error(`[TeXMesh Auth] Algoritmo JWT inválido: ${header.alg}`);
  }

  const signingInput = textEncoder.encode(`${headerB64}.${payloadB64}`);
  const sigBytes = base64UrlToBytes(sigB64);
  const valid = await crypto.subtle.verify(
    'Ed25519',
    publicKey,
    toArrayBuffer(sigBytes),
    toArrayBuffer(signingInput)
  );
  if (!valid) {
    throw new Error('[TeXMesh Auth] Firma JWT inválida');
  }

  const claims = JSON.parse(textDecoder.decode(base64UrlToBytes(payloadB64))) as AuthJwtClaims;
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const skew = options.clockSkewSeconds ?? 30;
  if (typeof claims.exp !== 'number' || claims.exp <= now) {
    throw new Error('[TeXMesh Auth] JWT expirado');
  }
  if (typeof claims.iat === 'number' && claims.iat > now + skew) {
    throw new Error('[TeXMesh Auth] JWT emitido en el futuro');
  }
  if (typeof claims.sub !== 'string' || typeof claims.email !== 'string') {
    throw new Error('[TeXMesh Auth] Claims obligatorios ausentes en JWT');
  }
  if (options.expectedIssuer !== undefined) {
    const allowedIssuers = Array.isArray(options.expectedIssuer)
      ? options.expectedIssuer
      : [options.expectedIssuer];
    if (typeof claims.iss !== 'string' || !allowedIssuers.includes(claims.iss)) {
      throw new Error(`[TeXMesh Auth] Emisor JWT no autorizado: ${String(claims.iss)}`);
    }
  }
  const effectiveType: AuthTokenType =
    claims.tokenType ?? (claims.projects ? 'project_access' : 'user_session');
  claims.tokenType = effectiveType;
  if (options.allowedTokenTypes && !options.allowedTokenTypes.includes(effectiveType)) {
    throw new Error(`[TeXMesh Auth] Tipo de token no permitido (${effectiveType})`);
  }
  return claims;
}

/**
 * Hash de contraseña portable (PBKDF2-SHA256, 100k iteraciones; soportado en Node y Cloudflare Workers).
 * Formato: pbkdf2$100000$<saltHex>$<hashHex>
 */
const PBKDF2_ITERATIONS = 100_000;

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(textEncoder.encode(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt: toArrayBuffer(salt),
        iterations: PBKDF2_ITERATIONS,
      },
      baseKey,
      256
    )
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2]!;
  const expectedHex = parts[3]!;
  if (
    !Number.isInteger(iterations) ||
    iterations < 10_000 ||
    iterations > 100_000 ||
    saltHex.length < 16 ||
    saltHex.length % 2 !== 0
  ) {
    return false;
  }

  const salt = new Uint8Array(saltHex.length / 2);
  for (let i = 0; i < salt.length; i++) {
    salt[i] = parseInt(saltHex.slice(i * 2, i * 2 + 2), 16);
  }

  const baseKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(textEncoder.encode(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt: toArrayBuffer(salt),
        iterations,
      },
      baseKey,
      256
    )
  );
  const actualHex = bytesToHex(derived);
  return timingSafeEqual(actualHex, expectedHex);
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
