<p align="center">
  <img src="./docs/assets/texmesh-banner.jpg" alt="TeXMesh — Local-First Collaborative LaTeX" width="100%" />
</p>

# TeXMesh

**Editor colaborativo de LaTeX Local-First con Pool Dinámico de N Hosts ($0/mes).**

**TeXMesh** es un *fork* independiente de código abierto basado en **Overleaf Community Edition (GNU AGPLv3)**, rediseñado para equipos pequeños (**≤ 50 personas**): conserva la experiencia visual y de edición de Overleaf CE (sin promociones, pagos ni SaaS), pero reemplaza los 10 microservicios, MongoDB Replica Set y Redis por **un único repositorio Node.js + SQLite WAL + Yjs CRDT + Cloudflare Free Tier**, permitiendo trabajar **en local/offline** y **delegar compilaciones LaTeX** entre las máquinas del equipo sin abrir puertos.

> **Aviso de Marca y Licencia:** TeXMesh es un proyecto comunitario independiente bajo licencia **GNU AGPLv3** y **no está afiliado, patrocinado ni respaldado por Overleaf ni Digital Science**. Consulta [NOTICE.md](./NOTICE.md) y [LICENSE](./LICENSE).

---

## Características Principales

- **Un solo repo clonable:** entra directo al dominio (`https://latex.cocorium.online`) sin instalar nada, o haz `git clone` para usar tu propia CPU/TeXLive y trabajar **100% offline** en `http://localhost:3000`.
- **Pool Dinámico de N Hosts ($0/mes):** cualquier PC con el repo desplegado puede tomar automáticamente el relevo como **Líder** mediante elección atómica en **Cloudflare D1** si el Host actual se apaga.
- **Interfaz y experiencia LaTeX familiar (fork de Overleaf CE):** diseño y tipografía del IDE de Overleaf CE (tema claro y oscuro + 16 temas de editor CodeMirror 6), gramáticas `lezer-latex` y `lezer-bibtex`, autocompletado (`\cite`, `\ref`, comandos), Outline en vivo, búsqueda en todo el proyecto, visor PDF.js con **SyncTeX bidireccional**, parser de errores clicables, comentarios anclados, historial de snapshots e importar/exportar `.zip`.
- **Compilación segura y delegada:** `latexmk` (con fallback multi-pasada nativo), afinidad de caché entre Compile Workers y aislamiento obligatorio con **Bubblewrap (`bwrap`)** o **Docker**.

---

## Documentación Modular (`docs/`)

| Sección | Documento |
| :--- | :--- |
| **Índice general** | [docs/README.md](./docs/README.md) |
| **Arquitectura y comparativa** | [docs/01-arquitectura.md](./docs/01-arquitectura.md) |
| **Red, Pool de N Hosts y Failover** | [docs/02-red-y-failover.md](./docs/02-red-y-failover.md) |
| **Sincronización Yjs, SQLite WAL y Blobs CAS** | [docs/03-sincronizacion-y-datos.md](./docs/03-sincronizacion-y-datos.md) |
| **Compilación LaTeX, SyncTeX y Seguridad** | [docs/04-compilacion-y-seguridad.md](./docs/04-compilacion-y-seguridad.md) |
| **Guía de Desarrollo Local y Pruebas** | [docs/06-desarrollo-local.md](./docs/06-desarrollo-local.md) |
| **Guía de Despliegue en Cloudflare ($0/mes)** | [docs/07-despliegue-cloudflare.md](./docs/07-despliegue-cloudflare.md) |

### Por Componente (Paquetes)
- [`@texmesh/protocol`](./docs/05-componentes/protocol.md) — Tipos compartidos, framing WS binario y JWT `EdDSA`
- [`@texmesh/latex-core`](./docs/05-componentes/latex-core.md) — Lezer LaTeX/BibTeX, parsers de logs, SyncTeX y Outline
- [`@texmesh/edge`](./docs/05-componentes/edge.md) — Cloudflare Worker + D1 + mock local
- [`@texmesh/node`](./docs/05-componentes/node.md) — Servidor único multi-rol (Líder / Réplica / Local / Worker)
- [`@texmesh/web`](./docs/05-componentes/web.md) — SPA React 19 + Design System Overleaf CE (rebranded TeXMesh) + CodeMirror 6 + PDF.js

---

## Inicio Rápido

```bash
npm install
npm run build
npm test
```

Consulta [docs/06-desarrollo-local.md](./docs/06-desarrollo-local.md) para levantar el clúster en local paso a paso, o [docs/07-despliegue-cloudflare.md](./docs/07-despliegue-cloudflare.md) para desplegar en tu dominio a $0/mes.

---

## Licencia y Aspectos Legales

- **Licencia:** Distribuido bajo **GNU Affero General Public License v3.0 (AGPL-3.0)** ([LICENSE](./LICENSE)).
- **Atribución y modificaciones (AGPLv3 §5 & §13):** Ver [NOTICE.md](./NOTICE.md) para el detalle de modificaciones respecto a Overleaf Community Edition, oferta de código fuente correspondiente, licencias de fuentes/librerías y descargo de marcas registradas.
