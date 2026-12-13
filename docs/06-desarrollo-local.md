# 06 — Desarrollo Local y Pruebas

Esta guía explica cómo levantar **TeXMesh** en tu máquina en menos de 2 minutos, simular un clúster multi-nodo con failover en `localhost` y ejecutar la suite completa de tests.

---

## Requisitos en tu PC

- **Node.js 22+** (incluye `node:sqlite` y `npm`; no requiere `pnpm` ni compiladores C++).
- *(Opcional, solo si quieres compilar LaTeX en esta PC)* **TeXLive** (`pdflatex` + `synctex`, y opcionalmente `latexmk`/`bibtex`/`biber`) + **Bubblewrap (`bwrap`)** en Linux (o **Docker** en macOS/Windows).

---

## 1. Instalación y Build

```bash
cd /home/f4nk1/Projects/texmesh
npm install
npm run build
```

---

## 2. Levantar el entorno local completo (1 Nodo)

### Terminal 1 — Control Plane mock local (SQLite en puerto `8787`)
```bash
npm run dev:edge
```

### Terminal 2 — Frontend Vite en desarrollo (puerto `5173`)
```bash
npm run dev:web
```
1. Abre `http://localhost:5173`.
2. Ve a **Registrarse** y crea la primera cuenta (se vuelve **Admin** automáticamente sin código de invitación).
3. En el panel **Admin** del Dashboard, pulsa **Copiar `NODE_AUTH_TOKEN`**.

### Terminal 3 — Nodo local (puerto `3000`)
```bash
cp .env.example .env
# Pega el token en NODE_AUTH_TOKEN=... dentro de .env
npm start
```
¡Listo! Ya puedes trabajar tanto desde `http://localhost:5173` (simulando entrar por el dominio web) como desde **`http://localhost:3000`** (tu instancia local con soporte offline).

---

## 3. Simular Multi-Nodo (Failover + Compilación Delegada) en `localhost`

Puedes comprobar en vivo cómo un nodo sin LaTeX delega compilaciones a otro nodo y cómo el failover releva al Líder si se apaga:

```bash
# Terminal A — Nodo A (Líder inicial, puerto 3001, simulando máquina SIN TeXLive)
PORT=3001 PUBLIC_URL=http://127.0.0.1:3001 DATA_DIR=./data-a \
NODE_ID=node-a EDGE_URL=http://127.0.0.1:8787 \
NODE_AUTH_TOKEN="<tu-token>" SHARE_COMPILER=false \
LEADER_LEASE_TTL_MS=10000 HEARTBEAT_INTERVAL_MS=3000 \
npm start

# Terminal B — Nodo B (Réplica + Compile Worker CON TeXLive, puerto 3002)
PORT=3002 PUBLIC_URL=http://127.0.0.1:3002 DATA_DIR=./data-b \
NODE_ID=node-b EDGE_URL=http://127.0.0.1:8787 \
NODE_AUTH_TOKEN="<tu-token>" SHARE_COMPILER=true \
LEADER_LEASE_TTL_MS=10000 HEARTBEAT_INTERVAL_MS=3000 \
npm start
```

Prueba estas 3 acciones en `http://localhost:5173`:
1. Crea un proyecto y pulsa **Compilar** → el panel de logs mostrará `Delegado → node-b` si `node-a` no tiene TeXLive o está ocupado.
2. Haz doble clic en el PDF → el editor saltará a la línea exacta (SyncTeX).
3. Mata la Terminal A con `Ctrl+C` (o `kill -9`) → en pocos segundos la barra superior cambiará a `node-b` y podrás seguir editando sin recargar ni perder texto.

---

## 4. Suite de Pruebas Automatizadas

```bash
# Chequeo estricto de tipos en los 5 paquetes
npm run typecheck

# Ejecutar todas las suites (protocol, latex-core, edge, node, web)
npm test
```

Para ejecutar un solo paquete:
```bash
npm run test -w @texmesh/node
npm run test -w @texmesh/edge
npm run test -w @texmesh/latex-core
```

---

Siguiente lectura: [07 — Despliegue en Cloudflare ($0/mes)](./07-despliegue-cloudflare.md)
