# Componente: `@texmesh/edge`

**Ubicación:** `packages/edge/`  
**Runtime:** Cloudflare Workers + D1 (producción $0/mes) y Node.js + `node:sqlite` (mock local para desarrollo/tests).

Es el **Plano de Control** ligero que siempre está online en el Edge de Cloudflare. No almacena documentos grandes ni PDFs; solo gestiona cuentas, permisos, proyectos y la elección atómica de Líder del Pool de Nodos.

---

## Estructura interna

- `schema.sql` — Esquema SQLite/D1 (`kv_config`, `users`, `projects`, `project_members`, `invites`, `nodes`, `leader_lease`).
- `src/db-adapter.ts` — Interfaz `EdgeSqlAdapter` común entre `D1SqlAdapter` (Cloudflare) y `NodeSqliteAdapter` (local). Garantiza que los tests corran exactamente el mismo SQL que producción.
- `src/app.ts` — Aplicación Hono con todas las rutas del Control Plane.
- `src/worker.ts` — Entrypoint de Cloudflare Worker (`wrangler.toml`).
- `src/local-mock.ts` — Servidor HTTP local (`npm run dev:edge`, puerto `8787`) y helper `startLocalEdgeServer()` para pruebas automatizadas.

---

## Endpoints principales

| Grupo | Ruta | Descripción |
| :--- | :--- | :--- |
| **Auth** | `GET /api/auth/jwks` | Clave pública `Ed25519` para verificación offline de JWT en todos los nodos |
| **Auth** | `POST /api/auth/register` | Registro (el 1er usuario es Admin; los siguientes requieren código `reg_...`, tope 50 usuarios) |
| **Auth** | `POST /api/auth/login`, `GET /api/auth/me` | Inicio de sesión y perfil actual |
| **Admin** | `POST /api/admin/invites` | Emite códigos de registro para nuevos miembros |
| **Admin** | `GET/PATCH /api/admin/users` | Lista usuarios y controla permisos `isAdmin` / `canBeHost` |
| **Admin** | `POST /api/admin/provision-tunnel` | *(Opcional)* Crea un Named Tunnel + CNAME en Cloudflare y devuelve solo el `CF_TUNNEL_TOKEN` |
| **Proyectos** | `GET/POST /api/projects`, `PATCH/DELETE /api/projects/:id` | CRUD de metadatos de proyecto |
| **Miembros** | `GET /api/projects/:id/members`, `POST /api/projects/:id/invites`, `POST /api/projects/invites/:code/accept`, `PATCH/DELETE /api/projects/:id/members/:userId` | Invitaciones (`EDITOR`/`VIEWER`), cambio de rol y revocación |
| **Permisos** | `POST /api/projects/:id/token` | Emite un JWT con el rol vigente del usuario en ese proyecto |
| **Clúster** | `GET /api/leader` | Discovery del Líder actual (`leaderNodeId`, `leaderUrl`, `term`, conteo de nodos y compiladores) |
| **Clúster** | `GET /api/nodes`, `GET /api/nodes/replicable-projects` | Lista de nodos activos y proyectos replicables para un nodo autenticado |
| **Clúster** | `POST /api/nodes/heartbeat` | Reporte de nodo + renovación o reclamo atómico de `leader_lease` |
| **Clúster** | `POST /api/nodes/step-down` | Liberación inmediata del lease al apagar un Líder ordenadamente |

---

## Comandos
```bash
npm run dev:edge              # Arranca el mock local en http://127.0.0.1:8787
npm run test -w @texmesh/edge # Ejecuta tests de auth, RBAC y elección atómica de Líder
```

Siguiente componente: [`@texmesh/node`](./node.md)
