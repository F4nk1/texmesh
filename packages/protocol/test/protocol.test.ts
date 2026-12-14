import { describe, expect, it } from 'vitest';
import {
  ReplicaSubType,
  SyncSubType,
  WireChannel,
  decodeJsonPayload,
  decodeWireFrame,
  encodeJsonPayload,
  encodeWireFrame,
  exportPublicJwk,
  generateEd25519KeyPair,
  hashPassword,
  importPublicJwk,
  localizeApiError,
  resolveAcceptLocale,
  sha256Hex,
  signAuthJwt,
  verifyAuthJwt,
  verifyPassword,
} from '../src/index.js';

describe('@texmesh/protocol', () => {
  it('encodes and decodes multiplexed binary wire frames including replica metadata subtypes', () => {
    const payload = encodeJsonPayload({ hello: 'world', n: 42 });
    const raw = encodeWireFrame({
      channel: WireChannel.DOC_SYNC,
      subType: SyncSubType.UPDATE,
      scope: 'proj-123/doc-abc',
      payload,
    });

    const decoded = decodeWireFrame(raw);
    expect(decoded.channel).toBe(WireChannel.DOC_SYNC);
    expect(decoded.subType).toBe(SyncSubType.UPDATE);
    expect(decoded.scope).toBe('proj-123/doc-abc');
    expect(decodeJsonPayload(decoded.payload)).toEqual({ hello: 'world', n: 42 });
    expect(ReplicaSubType.SNAPSHOT_META).toBe(0x06);
    expect(ReplicaSubType.COMPILE_META).toBe(0x07);
  });

  it('signs and verifies EdDSA JWTs with tokenType isolation and issuer validation', async () => {
    const kp = await generateEd25519KeyPair();
    const jwk = await exportPublicJwk(kp.publicKey);
    const importedPub = await importPublicJwk(jwk);

    const token = await signAuthJwt(
      {
        sub: 'user-1',
        email: 'ana@example.com',
        alias: 'Ana',
        isAdmin: true,
        canBeHost: true,
        projects: { 'proj-1': 'OWNER' },
      },
      kp.privateKey,
      { ttlSeconds: 300 }
    );

    const claims = await verifyAuthJwt(token, importedPub, {
      expectedIssuer: 'texmesh-edge',
      allowedTokenTypes: ['project_access'],
    });
    expect(claims.sub).toBe('user-1');
    expect(claims.tokenType).toBe('project_access');
    expect(claims.projects?.['proj-1']).toBe('OWNER');

    // Token type confusion must be rejected (SEC-02)
    await expect(
      verifyAuthJwt(token, importedPub, { allowedTokenTypes: ['user_session'] })
    ).rejects.toThrow(/Tipo de token no permitido/);

    // Wrong issuer must be rejected (SEC-10)
    await expect(
      verifyAuthJwt(token, importedPub, { expectedIssuer: 'other-issuer' })
    ).rejects.toThrow(/Emisor JWT no autorizado/);

    // Expired token must fail
    await expect(
      verifyAuthJwt(token, importedPub, { nowSeconds: claims.exp + 10 })
    ).rejects.toThrow(/expirado/);
  });

  it('hashes and verifies passwords with bounded PBKDF2 iterations and localizes errors ES/EN', async () => {
    const hashed = await hashPassword('s3cr3t-pass!');
    expect(await verifyPassword('s3cr3t-pass!', hashed)).toBe(true);
    expect(await verifyPassword('wrong-pass', hashed)).toBe(false);
    // DoS protection: reject > 100k iterations (SEC-10)
    expect(await verifyPassword('s3cr3t-pass!', 'pbkdf2$9999999$00112233445566778899aabbccddeeff$00')).toBe(
      false
    );

    const h = await sha256Hex('texmesh');
    expect(h).toHaveLength(64);

    expect(resolveAcceptLocale('en-US,en;q=0.9')).toBe('en');
    expect(resolveAcceptLocale('es-ES,es;q=0.9')).toBe('es');
    expect(localizeApiError('INVALID_CREDENTIALS', 'en')).toContain('Invalid');
    expect(localizeApiError('INVALID_CREDENTIALS', 'es')).toContain('Credenciales');
  });
});
