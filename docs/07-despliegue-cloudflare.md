# 07 — Despliegue en Producción ($0/mes con Cloudflare)

Esta guía conecta tu dominio de **GoDaddy gestionado con Cloudflare** para tener el dominio online 24/7 sin pagar servidores, usando el Pool Dinámico de PCs del grupo.

---

## Resumen de URLs

| Subdominio | Qué aloja | Costo |
| :--- | :--- | :--- |
| `https://latex.tudominio.com` | Frontend SPA en **Cloudflare Pages** (siempre vivo) | $0/mes |
| `https://edge.tudominio.com` | Control Plane en **Cloudflare Worker + D1** | $0/mes |
| `https://node-ana.tudominio.com` | Cloudflare Tunnel del clon local de Ana | $0/mes |
| `https://node-carlos.tudominio.com` | Cloudflare Tunnel del clon local de Carlos | $0/mes |

---

## Paso 1 — Base de Datos D1 y Worker (`packages/edge`)

```bash
cd packages/edge

# 1. Autenticar Wrangler en tu cuenta de Cloudflare
npx wrangler login

# 2. Crear base de datos D1 gratuita
npx wrangler d1 create texmesh-db
```

Copia el `database_id` generado en `packages/edge/wrangler.toml`, luego aplica el esquema y despliega:

```bash
# 3. Crear tablas en D1 remoto
npx wrangler d1 execute texmesh-db --remote --file=./schema.sql

# 4. Desplegar el Worker
npx wrangler deploy
```

En el panel de Cloudflare (**Workers & Pages → texmesh-edge → Settings → Domains & Routes**), vincula **`edge.tudominio.com`**.

### *(Opcional)* Aprovisionamiento automático de túneles para compañeros
Si quieres que el Worker cree túneles y subdominios `node-<alias>.tudominio.com` por API sin dar acceso a tu cuenta de Cloudflare:
1. Crea un **API Token** en Cloudflare con permisos únicamente de `Account: Cloudflare Tunnel: Edit` y `Zone: DNS: Edit` sobre tu dominio.
2. Guárdalo como secreto y agrega tus IDs en `packages/edge/wrangler.toml`:
   ```bash
   npx wrangler secret put CF_API_TOKEN
   ```
   ```toml
   [vars]
   CF_ACCOUNT_ID = "<tu-account-id>"
   CF_ZONE_ID = "<tu-zone-id>"
   CF_DOMAIN = "tudominio.com"
   ```
3. Un admin podrá llamar a `POST https://edge.tudominio.com/api/admin/provision-tunnel` con `{ "slug": "juan" }` para recibir únicamente el `CF_TUNNEL_TOKEN` de Juan.

---

## Paso 2 — Frontend SPA en Cloudflare Workers Static Assets (`packages/web`)

Desde la raíz del repositorio (tráfico estático gratuito ilimitado + DNS/SSL automático):

```bash
VITE_EDGE_URL=https://edge.tudominio.com npm run build -w @texmesh/web
npx wrangler deploy --config packages/web/wrangler.toml
```

Esto publica `packages/web/dist` y vincula automáticamente el dominio personalizado configurado en `packages/web/wrangler.toml` (`https://latex.tudominio.com`).

---

## Paso 3 — Primer Admin e Invitaciones del Grupo

1. Abre **`https://latex.tudominio.com`** y entra en **Registrarse**.
2. El primer usuario registrado queda automáticamente como **Admin** (sin código).
3. Desde el Dashboard:
   - En **Administración**, genera códigos de registro (`reg_...`) para invitar a tus compañeros (límite por defecto: 50 personas) y gestiona permisos `isAdmin` / `canBeHost`.
   - En **Hosts del clúster**, genera un **`NODE_AUTH_TOKEN`** revocable de larga duración (1 año) y copia el bloque `.env` listo para pegar.

---

## Paso 4 — Unir Máquinas del Equipo al Pool (`git clone`)

Cada miembro que quiera compilar en local, trabajar offline y/o servir como Host de relevo:

1. Clona el repo y prepara `.env`:
   ```bash
   git clone <URL-de-este-repo> texmesh && cd texmesh
   cp .env.example .env
   ```
2. Configura `.env`:
   ```env
   EDGE_URL=https://edge.tudominio.com
   PUBLIC_URL=https://node-juan.tudominio.com
   NODE_AUTH_TOKEN=<jwt-del-dashboard>
   CAN_LEAD=true
   SHARE_COMPILER=true
   SANDBOX_DRIVER=bwrap
   CF_TUNNEL_TOKEN=<token-del-tunel-de-juan>
   ```
3. Arranca el nodo (elige la forma que prefieras):
   - **Opción A — Nativo en Linux (más ligero si ya tienes Node + TeXLive + `bwrap`):**
     ```bash
     npm install && npm run build
     npm start
     # En otra terminal o servicio systemd:
     cloudflared tunnel run --token "$CF_TUNNEL_TOKEN"
     ```
   - **Opción B — Todo empaquetado con Docker Compose (incluye TeXLive + `bwrap` + `cloudflared`):**
     ```bash
     docker compose -f deploy/docker-compose.yml --profile tunnel up -d --build
     ```
     *(Si esa PC no va a compilar LaTeX y solo sincroniza/sirve como Líder, define `TEXMESH_DOCKER_TARGET=lite` en `.env` para construir una imagen ligera de ~150 MB.)*

4. Abre **`http://localhost:3000`** para trabajar en local/offline sincronizado con el dominio. Quien no haya clonado nada sigue entrando a **`https://latex.tudominio.com`**.
