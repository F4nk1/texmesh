import { describe, expect, it } from 'vitest';
import {
  WireChannel,
  SyncSubType,
  decodeJsonPayload,
  decodeWireFrame,
  encodeJsonPayload,
  encodeWireFrame,
  exportPublicJwk,
  generateEd25519KeyPair,
  hashPassword,
  importPublicJwk,
  sha256Hex,
  signAuthJwt,
  verifyAuthJwt,
  verifyPassword,
} from '../src/index.js';

describe('@texmesh/protocol', () => {
  it('encodes and decodes multiplexed binary wire frames', () => {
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
  });

  it('signs and verifies EdDSA JWTs with JWK round-trip', async () => {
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

    const claims = await verifyAuthJwt(token, importedPub);
    expect(claims.sub).toBe('user-1');
    expect(claims.email).toBe('ana@example.com');
    expect(claims.projects?.['proj-1']).toBe('OWNER');

    // Expired token must fail
    await expect(
      verifyAuthJwt(token, importedPub, { nowSeconds: claims.exp + 10 })
    ).rejects.toThrow(/expirado/);
  });

  it('hashes and verifies passwords with PBKDF2 and computes sha256Hex', async () => {
    const hashed = await hashPassword('s3cr3t-pass!');
    expect(await verifyPassword('s3cr3t-pass!', hashed)).toBe(true);
    expect(await verifyPassword('wrong-pass', hashed)).toBe(false);

    const h = await sha256Hex('texmesh');
    expect(h).toHaveLength(64);
  });
});
