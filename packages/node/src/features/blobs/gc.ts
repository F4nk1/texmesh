import type { CasBlobStore } from '../../blobs/cas.js';
import type { NodeStore } from '../../db/store.js';
import { logger } from '../../logger.js';
import type { YjsHub } from '../../sync/yjs-hub.js';

export interface BlobGcResult {
  scanned: number;
  referenced: number;
  deleted: number;
  skippedRecent: number;
}

/**
 * Mark-and-sweep Garbage Collector para blobs huérfanos en CAS (Bug #9).
 * Conserva todo blob referenciado por:
 * - Cualquier manifiesto Yjs (activo o persistido en SQLite)
 * - Cualquier snapshot en `snapshots`
 * - Cualquier resultado retenido en `compile_results` (PDF, SyncTeX, outputFiles)
 * Y únicamente elimina blobs no referenciados más antiguos que `minAgeMs`.
 */
export function gcOrphanBlobs(options: {
  cas: CasBlobStore;
  store: NodeStore;
  hub: YjsHub;
  minAgeMs?: number;
  nowMs?: number;
}): BlobGcResult {
  const minAgeMs = options.minAgeMs ?? 24 * 60 * 60 * 1000;
  const nowMs = options.nowMs ?? Date.now();

  const referenced = options.store.listAllReferencedBlobHashes();
  const projectIds = new Set<string>([
    ...options.store.listStoredProjectIds(),
    ...options.store.listLocalProjects().map((p) => p.id),
  ]);

  for (const pid of projectIds) {
    const entries = options.hub.listManifestEntries(pid);
    for (const entry of entries) {
      if (entry.kind === 'blob' && entry.blobHash) {
        referenced.add(entry.blobHash);
      }
    }
  }

  const allStored = options.cas.listAll();
  const deletedHashes: string[] = [];
  let skippedRecent = 0;

  for (const hash of allStored) {
    if (referenced.has(hash)) continue;
    const mtimeMs = options.cas.statMtimeMs(hash);
    if (mtimeMs !== null && nowMs - mtimeMs < minAgeMs) {
      skippedRecent++;
      continue;
    }
    if (options.cas.delete(hash)) {
      deletedHashes.push(hash);
    }
  }

  if (deletedHashes.length > 0) {
    options.store.pruneDeletedBlobUploadRecords(deletedHashes);
    logger.info('gc', `CAS GC completado: ${deletedHashes.length} blobs huérfanos eliminados`, {
      scanned: allStored.length,
      referenced: referenced.size,
      skippedRecent,
    });
  }

  return {
    scanned: allStored.length,
    referenced: referenced.size,
    deleted: deletedHashes.length,
    skippedRecent,
  };
}
