import fs from 'node:fs';
import path from 'node:path';
import { randomHex, sha256Hex } from '@texmesh/protocol';

const SHA256_REGEX = /^[a-f0-9]{64}$/;

export class CasBlobStore {
  public readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  public assertValidHash(hash: string): void {
    if (!SHA256_REGEX.test(hash)) {
      throw new Error(`[TeXMesh CAS] Hash SHA-256 inválido: ${hash}`);
    }
  }

  public getPath(hash: string): string {
    this.assertValidHash(hash);
    return path.join(this.rootDir, hash.slice(0, 2), hash.slice(2, 4), hash);
  }

  public has(hash: string): boolean {
    if (!SHA256_REGEX.test(hash)) return false;
    return fs.existsSync(this.getPath(hash));
  }

  public async put(data: Uint8Array): Promise<string> {
    const hash = await sha256Hex(data);
    const target = this.getPath(hash);
    if (fs.existsSync(target)) return hash;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.${randomHex(6)}.tmp`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, target);
    return hash;
  }

  public async putVerified(expectedHash: string, data: Uint8Array): Promise<void> {
    this.assertValidHash(expectedHash);
    const actual = await sha256Hex(data);
    if (actual !== expectedHash) {
      throw new Error(
        `[TeXMesh CAS] Integridad SHA-256 fallida (esperado=${expectedHash}, recibido=${actual})`
      );
    }
    const target = this.getPath(expectedHash);
    if (fs.existsSync(target)) return;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.${randomHex(6)}.tmp`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, target);
  }

  public get(hash: string): Uint8Array | null {
    if (!SHA256_REGEX.test(hash)) return null;
    const target = this.getPath(hash);
    if (!fs.existsSync(target)) return null;
    return new Uint8Array(fs.readFileSync(target));
  }

  public findMissing(hashes: string[]): string[] {
    const missing: string[] = [];
    for (const h of hashes) {
      if (SHA256_REGEX.test(h) && !this.has(h)) {
        missing.push(h);
      }
    }
    return missing;
  }

  public listAll(): string[] {
    const out: string[] = [];
    if (!fs.existsSync(this.rootDir)) return out;
    for (const l1 of fs.readdirSync(this.rootDir)) {
      const p1 = path.join(this.rootDir, l1);
      if (!fs.statSync(p1).isDirectory()) continue;
      for (const l2 of fs.readdirSync(p1)) {
        const p2 = path.join(p1, l2);
        if (!fs.statSync(p2).isDirectory()) continue;
        for (const file of fs.readdirSync(p2)) {
          if (SHA256_REGEX.test(file)) out.push(file);
        }
      }
    }
    return out;
  }

  public statMtimeMs(hash: string): number | null {
    if (!SHA256_REGEX.test(hash)) return null;
    const target = this.getPath(hash);
    try {
      return fs.statSync(target).mtimeMs;
    } catch {
      return null;
    }
  }

  public delete(hash: string): boolean {
    if (!SHA256_REGEX.test(hash)) return false;
    const target = this.getPath(hash);
    try {
      if (!fs.existsSync(target)) return false;
      fs.unlinkSync(target);
      return true;
    } catch {
      return false;
    }
  }
}
