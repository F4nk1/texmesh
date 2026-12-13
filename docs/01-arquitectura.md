# 01 — Arquitectura General

**TeXMesh** es un editor colaborativo de **LaTeX** inspirado en Overleaf, diseñado específicamente para grupos pequeños (**≤ 50 personas**) que buscan **alto rendimiento**, **trabajo local/offline** y **costo $0/mes**.

---

## La idea central: un único repositorio, dos formas de entrar

En lugar de una arquitectura cliente-servidor clásica pesada o una app de escritorio aparte, todo el sistema vive en **un único repositorio Node.js + TypeScript**:

1. **Sin clonar nada (solo navegador):** entras a `https://latex.tudominio.com`, colaboras en tiempo real y compilas PDFs usando los recursos de cualquier compañero del pool conectado.
2. **Clonando el repo (`git clone`):** levantas la misma aplicación en tu máquina (`http://localhost:3000`). Trabajas con tu SQLite local y tu propio TeXLive (incluso **100% offline**), sincronizas automáticamente con el grupo al tener internet y, si quieres, compartes tu compilador y actúas como Host de relevo del dominio.

```mermaid
flowchart TB
    subgraph Edge["Cloudflare Free Tier ($0/mes)"]
        PAGES["Cloudflare Pages\nlatex.tudominio.com (SPA)"]
        WORKER["Cloudflare Worker + D1\nAuth, Permisos, /api/leader, Lease"]
    end

    subgraph Pool["Pool Dinámico de N Clones (Mismo Repo Node.js)"]
        L["PC A — LÍDER ACTUAL\nYjs Hub + SQLite WAL + CAS + Broker"]
        R1["PC B — RÉPLICA + COMPILE WORKER\nReplica Yjs/Blobs + TeXLive aislado"]
        R2["PC C — NODO LOCAL\nEdición local/offline + Sync al Líder"]
    end

    U["Usuario Web (sin instalar nada)"]

    U -->|"1. Abre UI"| PAGES
    U -->|"2. Consulta Líder"| WORKER
    U <-->|"3. WS Yjs + Blobs directo al túnel"| L
    R1 <-->|"Sync CRDT + Jobs LaTeX"| L
    R2 <-->|"Sync CRDT (offline-safe)"| L
    L -.->|"Renueva Lease"| WORKER
    R1 -.->|"Heartbeat (standby)"| WORKER
```

---

## Comparativa frente a Overleaf CE clásico

| Dimensión | Overleaf CE estándar | TeXMesh (≤ 50 usuarios) |
| :--- | :--- | :--- |
| **Servicios backend** | 10 microservicios Node + `runit` + `nginx` | **1 servidor Node.js** + 1 Cloudflare Worker liviano |
| **Base de datos** | MongoDB 8 (Replica Set) + Redis 6.2 | **SQLite 3 WAL (`node:sqlite`)** + **Cloudflare D1** |
| **Almacenamiento binario** | `filestore` + S3 / disco separado | **Disco local CAS** (`/data/blobs/<sha256>`) |
| **Colaboración** | ShareJS OT + fork de Socket.IO 0.9 | **Yjs CRDT** en 2 niveles sobre **WebSocket binario** |
| **Trabajo offline** | No soportado | **Nativo** (`localhost` con SQLite + `IndexedDB` en web) |
| **RAM en reposo** | ~2.5 – 4.0 GB | **~80 – 120 MB** por nodo |
| **Costo mensual** | Servidor dedicado / VPS grande | **$0/mes** (Cloudflare Free + PCs del grupo) |

---

## Stack tecnológico

- **Runtime:** Node.js 22/24/26 LTS + TypeScript estricto + `npm workspaces` (cero compilación C++ externa gracias a `node:sqlite` integrado).
- **Backend:** Hono + `ws` + `yjs` + `y-protocols` + `fflate` (ZIP).
- **Frontend:** Vite + React 19 + Tailwind CSS v4 + CodeMirror 6 + `y-indexeddb` + `pdfjs-dist`.
- **Motores LaTeX (extraídos de Overleaf CE, AGPLv3):** `lezer-latex`, `lezer-bibtex`, `LatexLogParser`, `BibLogParser` y `SynctexOutputParser`.
- **Aislamiento de compilación:** `latexmk` (o pipeline multi-pasada nativo) dentro de **Bubblewrap (`bwrap`)** o **Docker**.

---

Siguiente lectura: [02 — Red, Pool de Hosts y Failover](./02-red-y-failover.md)
