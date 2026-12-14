# Mapa Arquitectónico 1-a-1: Overleaf CE ↔ TeXMesh

Este documento facilita la auditoría manual de código lado a lado entre **Overleaf Community Edition** y **TeXMesh**.

## Filosofía del Fork

TeXMesh conserva la **estructura de carpetas, diseño visual, UX y lógica de dominio de Overleaf CE**, aislando **quirúrgicamente** las piezas propias de nuestra arquitectura de red (Local-First Yjs CRDT, SQLite WAL, Cloudflare Workers + D1, Pool Dinámico de N Hosts y Compilación Delegada en Sandbox) en dos carpetas dedicadas:

- **Frontend:** `packages/web/src/texmesh/`
- **Backend (Edge y Node):** `packages/edge/src/mesh/` y `packages/node/src/mesh/`

Todo lo que vive en `features/` corresponde directamente al dominio de Overleaf CE.

---

## 1. Frontend (`packages/web/src/`)

| Overleaf CE (`services/web/frontend/js/...`) | TeXMesh (`packages/web/src/...`) | Notas |
| --- | --- | --- |
| `features/ide-react/` | `features/ide-react/` (`IdeWorkspace.tsx`, `components/{TopToolbar,MenuBar,IdeRail,EditorTabs,FileView}.tsx`) | Shell del IDE, splitter SyncTeX, tabs multi-archivo y layout 5 modos |
| `features/source-editor/` | `features/source-editor/` (`LatexEditor.tsx`, `commands/formatting.ts`, `extensions/visual-mode.ts`, `components/{EditorToolbar,TabularContextBar,BreadcrumbsBar,SearchForm,SymbolPalette,EditorContextMenu,FigureModal,TableGeneratorModal,LinkModal}.tsx`) | CodeMirror 6 + modo Visual + Vim/Emacs + Linter + Preview KaTeX |
| `features/editor-floating-menu/` | `features/editor-floating-menu/EditorFloatingMenu.tsx` | Píldora flotante al seleccionar texto |
| `features/pdf-preview/` | `features/pdf-preview/` (`PdfViewer.tsx`, `components/{CompileButton,PdfToolbar,LogsPanel}.tsx`) | PDF.js oficial (`textLayer` + `annotationLayer`), SyncTeX y logs |
| `features/project-list/` | `features/project-list/` (`Dashboard.tsx`, `components/{ProjectListSidebar,ProjectTable,NewProjectModal,NewTagModal}.tsx`) | Tabla ordenable, etiquetas de color, archivo, papelera y plantillas |
| `features/file-tree/` | `features/file-tree/FileTree.tsx` | Árbol con drag & drop, carpetas y archivo principal |
| `features/outline/` | `features/outline/OutlinePanel.tsx` | Esquema jerárquico de secciones multi-archivo |
| `features/project-search/` | `features/project-search/ProjectSearchPanel.tsx` | Búsqueda global (Regex / Case / Whole word) |
| `features/history/` | `features/history/HistoryPanel.tsx` | Timeline, snapshots etiquetados y diff línea a línea |
| `features/review-panel/` | `features/review-panel/CommentsPanel.tsx` | Hilos de comentarios anclados por `Y.RelativePosition` |
| `features/chat/` | `features/chat/ChatPanel.tsx` | Chat colaborativo en tiempo real |
| `features/share-project-modal/` | `features/share-project-modal/ShareModal.tsx` | Invitaciones por correo / enlace y roles RBAC |
| `features/command-palette/` | `features/command-palette/CommandPaletteModal.tsx` | Paleta `Ctrl+K` y salto `:línea` |
| `features/ide-settings/` | `features/ide-settings/SettingsModal.tsx` | Modal de 2 columnas (Proyecto / Editor) |
| `features/word-count-modal/` | `features/word-count-modal/WordCountModal.tsx` | Conteo AST estilo TeXcount |
| `features/hotkeys-modal/` | `features/hotkeys-modal/{HotkeysModal,AboutLegalModal}.tsx` | Atajos OS-aware y atribución AGPLv3 |
| `features/notifications/` | `features/notifications/Notifications.tsx` | Banners, toasts flotantes y modales de confirmación |
| `features/auth/` | `features/auth/AuthScreen.tsx` | Login, registro con invitación y modo offline |
| **Único de TeXMesh** | **`texmesh/api/{session-storage,edge-api,node-api,index}.ts`** | Cliente REST hacia Edge D1 y Nodo Líder/Local |
| **Único de TeXMesh** | **`texmesh/sync/{project-session,zip-client}.ts`** | Cliente Local-First Yjs + IndexedDB + Reconexión automática al Líder |
| **Único de TeXMesh** | **`texmesh/i18n/{translations,I18nContext}.tsx`** | Selector bilingüe ES/EN con paridad 100% |
| **Único de TeXMesh** | **`texmesh/cluster/{ClusterHostsPanel,AdminPanel}.tsx`** | Pool de hosts, tokens `NODE_AUTH_TOKEN`, provisión Cloudflare Tunnel |

---

## 2. Motor LaTeX (`packages/latex-core/src/`)

| Overleaf CE | TeXMesh (`packages/latex-core/src/`) |
| --- | --- |
| `libraries/latex-log-parser/` | `log-parser/` (`latex-log-parser.ts`, `bib-log-parser.ts`, `error-hints.ts`) |
| `features/source-editor/lezer-latex` & `lezer-bibtex` | `grammars/{latex.grammar,bibtex.grammar}` + `codemirror/{latex-support,bibtex-support}.ts` |
| `features/outline/` & `word-count` | `outline/outline-extractor.ts`, `word-count/texcount.ts`, `linter/` |

---

## 3. Backend Edge (`packages/edge/src/`) — Plano de Control (Cloudflare Workers + D1)

| Overleaf CE (`services/web/app/src/Features/...`) | TeXMesh Edge (`packages/edge/src/...`) |
| --- | --- |
| `Authentication/` | `core/auth.ts`, `core/rate-limit.ts`, `features/authentication/routes.ts` |
| `Project/` | `features/projects/routes.ts` (incluye adopción de proyectos offline `proj_local_*`) |
| `Collaborators/` | `features/collaborators/routes.ts` |
| `Tags/` | `features/tags/routes.ts` |
| `Admin/` | `features/admin/routes.ts` |
| **Único de TeXMesh (N-Host Mesh)** | **`mesh/leader-election.ts`, `mesh/node-tokens.ts` (+ `/api/nodes/verify-host`), `mesh/nodes-routes.ts`** |

---

## 4. Backend Node (`packages/node/src/`) — Plano de Datos, Yjs y Compilación

| Overleaf CE (`services/...`) | TeXMesh Node (`packages/node/src/...`) |
| --- | --- |
| `real-time` + `document-updater` | `sync/yjs-hub.ts`, `features/documents/routes.ts` |
| `filestore` | `blobs/cas.ts`, `features/blobs/routes.ts`, `features/blobs/gc.ts` (GC automático de blobs huérfanos) |
| `clsi` | `compile/{runner,broker}.ts`, `features/compile/routes.ts` |
| `project-history` | `features/history/routes.ts` |
| `zip-export` | `compile/zip.ts`, `features/zip/routes.ts` |
| **Único de TeXMesh (N-Host Mesh)** | **`mesh/{ws-keepalive,role-manager,replica-client,replica-hub,worker-client,offline-sync}.ts`** |

---

## 5. Comandos de Operación y Despliegue (1 Comando)

```bash
# 1. Generar/guardar NODE_AUTH_TOKEN (1 año, revocable) en .env
npm run node:auth

# 2. Desplegar Edge (Workers + D1) + Frontend Web (Workers Assets) a Cloudflare
npm run deploy:cloudflare

# 3. Levantar Nodo + Túnel en Docker con tu túnel nombrado local (data/cloudflared.yml)
npm run docker:up

#    O levantar usando CF_TUNNEL_TOKEN desde .env
npm run docker:up:token

# 4. Ver logs / reconstruir / detener Docker Compose
npm run docker:logs
npm run docker:rebuild
npm run docker:down
```
