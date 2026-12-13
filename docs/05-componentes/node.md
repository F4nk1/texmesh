# Componente: `@texmesh/node`

**Ubicación:** `packages/node/`  
**Runtime:** Node.js 22/24/26 LTS (`node:sqlite` integrado, cero dependencias C++ compilables).

Es el **único servidor Node.js** del repositorio. Según el estado del *lease* en `@texmesh/edge`, cada instancia cambia automáticamente entre **Líder**, **Réplica + Compile Worker** o **Nodo Local Offline**.

---

## Mapa de módulos internos

```text
packages/node/src/
├── cli.ts                  # Entrypoint CLI: carga .env automáticamente y maneja step-down en SIGINT/SIGTERM
├── config.ts               # Configuración, ID persistente de nodo y detección real de TeXLive/bwrap/Docker
├── server.ts               # Servidor HTTP (Hono) + WebSockets (ws) + servicio estático de packages/web/dist
├── db/
│   └── store.ts            # SQLite 3 WAL (local_projects, yjs_docs, snapshots, compile_results, kv_meta)
├── blobs/
│   └── cas.ts              # Content-Addressed Storage SHA-256 en disco (/data/blobs/aa/bb/<hash>)
├── sync/
│   ├── yjs-hub.ts          # Salas Yjs 2 niveles, Awareness, RBAC, flush agrupado, snapshots y anti-eco
│   └── replica-client.ts   # Replicación continua Réplica ↔ Líder (Yjs + reconciliación de blobs offline)
├── cluster/
│   └── role-manager.ts     # Máquina de estados LEADER / REPLICA / OFFLINE + caché offline de JWKS
└── compile/
    ├── runner.ts           # latexmk + fallback multi-pasada, SyncTeX view/edit, bwrap/Docker y watchdog
    ├── broker.ts           # Pool de Compile Workers con afinidad de caché y cola de concurrencia
    ├── worker-client.ts    # Cliente WS saliente (/ws/worker) para prestar compilación sandboxed al Líder
    └── zip.ts              # Exportación e importación .zip segura (fflate)
```

---

## Canales WebSocket y Endpoints HTTP

### WebSockets (multiplexados con `@texmesh/protocol`)
- `WS /ws/project/:projectId?token=<jwt>` — Clientes del navegador (Yjs 2 niveles + Awareness + eventos de compilación).
- `WS /ws/replica?nodeId=<id>&token=<jwt>` — Nodos Réplica sincronizando proyectos en continuo con el Líder.
- `WS /ws/worker?nodeId=<id>&token=<jwt>` — Compile Workers ofreciendo su TeXLive sandboxed mediante conexión saliente.

### REST API
- **Estado:** `GET /health`, `GET /api/node/status`
- **Blobs CAS:** `POST /api/blobs`, `PUT /api/blobs/:hash`, `GET /api/blobs/:hash`, `POST /api/blobs/missing`
- **Proyectos:** `POST /api/projects/:id/seed`, `GET /api/projects/:id/files`
- **Compilación y SyncTeX:** `POST /api/projects/:id/compile`, `GET /api/projects/:id/compile/latest`, `POST /api/projects/:id/synctex/forward`, `POST /api/projects/:id/synctex/inverse`
- **Versiones y ZIP:** `GET/POST /api/projects/:id/snapshots`, `POST /api/projects/:id/snapshots/:snapId/restore`, `GET /api/projects/:id/export.zip`, `POST /api/projects/:id/import.zip`
- **UI Local Offline:** sirve automáticamente `packages/web/dist` en `http://localhost:3000`.

---

## Variables de entorno clave (`.env`)

| Variable | Por defecto | Qué controla |
| :--- | :--- | :--- |
| `PORT` / `DATA_DIR` | `3000` / `./data` | Puerto local y carpeta persistente (SQLite + blobs + caché LaTeX) |
| `EDGE_URL` | `http://127.0.0.1:8787` | URL del Control Plane (`packages/edge`) |
| `PUBLIC_URL` | `http://127.0.0.1:3000` | URL pública de tu Cloudflare Tunnel si `CAN_LEAD=true` |
| `NODE_AUTH_TOKEN` | *(vacío)* | JWT del usuario propietario del nodo (copiable desde el Dashboard) |
| `CAN_LEAD` | `true` | Permite a este nodo asumir el rol de Líder si el actual cae |
| `SHARE_COMPILER` | `true` | Registra este nodo como Compile Worker para el grupo |
| `SANDBOX_DRIVER` | `bwrap` | `bwrap` (Linux), `docker` (multiplataforma) o `local` (solo compilación propia) |

---

## Pruebas
```bash
npm run test -w @texmesh/node
```
Ejecuta compilación real con `pdflatex` + SyncTeX, pruebas de seguridad (`\write18`, path traversal, sandbox obligatorio, watchdog), delegación Líder → Worker, failover por caída abrupta de Líder y reconciliación offline de blobs.

Siguiente componente: [`@texmesh/web`](./web.md)
