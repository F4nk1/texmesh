# Componente: `@texmesh/protocol`

**Ubicación:** `packages/protocol/`  
**Dependencias externas:** ninguna (100% WebCrypto + TypeScript puro, portable a Node.js, Cloudflare Workers y navegadores).

Es la capa de contratos compartidos que asegura que `edge`, `node` y `web` hablen exactamente el mismo idioma sin duplicar tipos ni codecs.

---

## Módulos

### 1. `src/types.ts` — Contratos de Dominio
Define todas las interfaces compartidas:
- **Identidad y permisos:** `PeerRole` (`OWNER | EDITOR | VIEWER`), `UserProfile`, `AuthJwtClaims`, `InviteRecord`, `canEditRole()`.
- **Proyectos y manifiesto:** `ProjectSummary`, `ProjectManifestEntry` (indexado por `fileId`), `CommentThread`, `SnapshotMeta`.
- **Clúster:** `NodeRole` (`LEADER | REPLICA | OFFLINE`), `NodeDescriptor`, `LeaderInfo`, `HeartbeatRequest`, `HeartbeatResponse`.
- **Compilación y SyncTeX:** `LatexCompiler`, `CompileRequest`, `CompileResult`, `WorkerJobPayload`, `WorkerJobResult`, `SynctexForwardBox`, `SynctexInverseLocation`.

### 2. `src/wire.ts` — Framing Binario Multiplexado
Permite transportar múltiples canales (manifiesto, varios documentos Yjs, cursores, eventos de sala, replicación y RPC de compilación) sobre **un único WebSocket binario**:

```text
Byte 0       : version (0x01)
Byte 1       : channel (WireChannel: 0x01..0x07)
Byte 2       : subType (uint8)
Bytes 3..4   : scopeLen (uint16 big-endian)
Bytes 5..N-1 : scope UTF-8 (projectId, projectId/docId o jobId)
Bytes N..end : payload binario (Yjs update / stateVector / JSON UTF-8)
```

| Canal (`WireChannel`) | Uso |
| :--- | :--- |
| `0x01 MANIFEST_SYNC` | Sincronización Yjs del árbol de archivos y comentarios (`__manifest__`) |
| `0x02 DOC_SYNC` | Sincronización perezosa de un documento individual (`projectId/docId`) |
| `0x03 AWARENESS` | Cursores remotos, selecciones y usuarios conectados |
| `0x04 ROOM_EVENT` | Eventos efímeros (`compile:started`, `compile:finished`) |
| `0x05 WORKER_RPC` | Registro y despacho de compilaciones Líder ↔ Compile Worker |
| `0x06 REPLICA_SYNC` | Handshake inicial (`HELLO`, `PROJECT_LIST`) Líder ↔ Réplica |
| `0x07 CONTROL` | Ping/pong, errores y avisos de control |

### 3. `src/auth.ts` — Criptografía Portable (WebCrypto)
- **JWT `EdDSA` (`Ed25519`):** `generateEd25519KeyPair()`, `exportPublicJwk()`, `importPublicJwk()`, `signAuthJwt()`, `verifyAuthJwt()`.
- **Contraseñas:** `hashPassword()` y `verifyPassword()` con `PBKDF2-SHA256` (100,000 iteraciones, compatible tanto con Node.js como con el runtime restringido de Cloudflare Workers).
- **Hashes:** `sha256Hex()`, `randomHex()`, `bytesToBase64Url()`, `base64UrlToBytes()`.

---

## Pruebas
```bash
npm run test -w @texmesh/protocol
```
Valida codificación/decodificación de tramas binarias, firma/verificación JWT con expiración y round-trip JWK, y hashing PBKDF2/SHA-256.

Siguiente componente: [`@texmesh/latex-core`](./latex-core.md)
