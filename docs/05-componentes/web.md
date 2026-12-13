# Componente: `@texmesh/web`

**Ubicación:** `packages/web/`  
**Stack:** Vite 6 + React 19 + TypeScript + **Overleaf CE Design System (Bootstrap 5 + SCSS + Fuentes reales + Material Symbols + 16 temas CodeMirror 6 de Overleaf)** + `react-resizable-panels` + CodeMirror 6 + `pdfjs-dist` + `yjs` / `y-indexeddb`.

Es una SPA estática moderna diseñada para desplegarse en **Cloudflare Pages** (siempre disponible bajo tu dominio) y servirse también directamente desde `packages/node` en **`http://localhost:3000`** para trabajo 100% offline.

---

## Capa de Red y Resiliencia (`src/net/`)

- **`api.ts`:**
  - `detectServingNode()`: detecta automáticamente si la página se abrió desde un nodo local (`localhost:3000`) o desde Cloudflare Pages.
  - Clientes tipados `EdgeApi` (auth, proyectos, invitaciones, discovery `/api/leader`) y `NodeApi` (compilación, SyncTeX, blobs CAS, snapshots, ZIP).
- **`project-session.ts` (`ProjectSession`):**
  - Administra `manifestDoc` + carga perezosa `openDoc(docId)` + persistencia offline en navegador con `y-indexeddb`.
  - **Failover transparente:** si se cierra el WebSocket contra el Líder actual, re-consulta `GET /api/leader` con *backoff* exponencial y reconecta automáticamente al nuevo Líder sincronizando cambios locales sin recargar la página.

---

## Funcionalidades del IDE (`src/features/`)

| Módulo | Archivo principal | Qué ofrece al usuario |
| :--- | :--- | :--- |
| **Autenticación** | `auth/AuthScreen.tsx` | Login, registro con código de invitación y selector de Control Plane |
| **Dashboard** | `dashboard/Dashboard.tsx` | Lista de proyectos, crear, importar `.zip`, aceptar invitaciones, panel Admin y monitor en vivo del Pool de Nodos |
| **IDE 3 Paneles** | `ide/IdeWorkspace.tsx` | Orquesta árbol, editor, visor PDF, SyncTeX, precarga de `.bib` e indicador de estado (`Local` / `Líder` / `Offline`) |
| **Árbol de Archivos** | `sidebar/FileTree.tsx` | Crear, renombrar por `fileId`, eliminar, marcar `main.tex`, subir binarios al CAS y previsualizar imágenes |
| **Outline** | `sidebar/OutlinePanel.tsx` | Navegación instantánea por secciones extraídas en vivo con `lezer-latex` |
| **Editor LaTeX/BibTeX** | `editor/LatexEditor.tsx` | CodeMirror 6 + `lezer-latex`/`lezer-bibtex`, autocompletado (`\cite`, `\ref`, comandos), cursores remotos (`yCollab`), plegado y atajos `Ctrl+S` / `Ctrl+Enter` |
| **Visor PDF + SyncTeX** | `pdf/PdfViewer.tsx` | Renderizado nítido `pdfjs-dist` con `devicePixelRatio`, zoom, descarga, resaltado SyncTeX forward y doble clic para SyncTeX inverse |
| **Logs Parseados** | `panels/LogsPanel.tsx` | Resumen de errores/warnings clicables hacia archivo y línea (`LatexLogParser`) + vista de log crudo |
| **Comentarios** | `panels/CommentsPanel.tsx` | Hilos de revisión anclados con `Y.RelativePosition` (siguen al texto al editar) |
| **Historial** | `panels/HistoryPanel.tsx` | Creación y restauración en vivo de snapshots guardados en SQLite |
| **Compartir** | `panels/ShareModal.tsx` | Invitaciones `EDITOR`/`VIEWER`, cambio de roles y revocación de miembros |

---

## Optimización del Bundle (`vite.config.ts`)
El build aplica *code-splitting* manual en 4 chunks cacheables (`vendor-react`, `vendor-yjs`, `vendor-codemirror`, `vendor-pdfjs`) más el código de la aplicación (~136 kB gzip), acelerando la carga desde Cloudflare Pages.

---

Siguiente lectura: [06 — Desarrollo Local y Pruebas](../06-desarrollo-local.md)
