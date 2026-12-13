# Legal Notice, Attribution & Trademark Disclaimer

**TeXMesh** is free and open-source software licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** (full text in [`LICENSE`](./LICENSE)).

---

## 1. Prominent Notice of Modification (GNU AGPL-3.0 §5)

TeXMesh is an independent, modified derivative work forked/derived from **Overleaf Community Edition** (<https://github.com/overleaf/overleaf>), originally copyright Overleaf / ShareLaTeX contributors and distributed under the GNU Affero General Public License v3.0.

**Summary of modifications (2026 — TeXMesh contributors / F4nk1):**
- Replaced Overleaf's multi-service Docker / MongoDB Replica Set / Redis / ShareJS OT backend with a unified Local-First **Node.js LTS + `node:sqlite` (WAL) + Yjs CRDT + SHA-256 CAS** node (`packages/node`).
- Added a serverless **Cloudflare Worker + D1** control plane (`packages/edge`) for invite-only team authentication (`EdDSA` JWT), project RBAC, and atomic leader election across a dynamic pool of N peer hosts.
- Added sandboxed (`bwrap` / Docker) local and delegated remote LaTeX compilation with cache affinity and bidirectional SyncTeX.
- Rebuilt the frontend SPA (`packages/web`) in React 19 + Vite 6 + TypeScript on top of Overleaf Community Edition's open-source SCSS design system, bundled open-licensed fonts, and CodeMirror 6 themes, removing all SaaS billing, subscription, promotion, survey, and marketing modules.
- Replaced all Overleaf trademarked logos and branding with original **TeXMesh** visual assets.

---

## 2. Remote Network Interaction & Corresponding Source (GNU AGPL-3.0 §13)

In compliance with Section 13 of the GNU AGPL-3.0, any user interacting with a hosted instance of TeXMesh over a computer network is offered access to the complete Corresponding Source code free of charge at:

- **Repository:** <https://github.com/F4nk1/texmesh>
- **License:** [`LICENSE`](./LICENSE)

Every hosted instance displays visible links to this repository and license notice inside the login screen, dashboard footer, and IDE *Help → About TeXMesh & License* dialog.

---

## 3. Trademark & Non-Affiliation Disclaimer

**TeXMesh is an independent community open-source fork and is NOT affiliated with, sponsored by, authorized by, or endorsed by Overleaf or Digital Science.**

- *"Overleaf"* and the Overleaf leaf logo are registered trademarks of Digital Science / Overleaf.
- All Overleaf trademarked SVG/PNG logos have been removed from this repository and replaced with original **TeXMesh** artwork (`docs/assets/texmesh-icon.jpg`, `docs/assets/texmesh-banner.jpg`, `packages/web/src/overleaf/img/texmesh-brand/*`).
- Any remaining references to "Overleaf" in source code comments, documentation, or this `NOTICE.md` exist solely for truthful historical attribution and license compliance under GNU AGPL-3.0.

---

## 4. Upstream Components Derived from Overleaf Community Edition (AGPL-3.0)

Copyright © Overleaf / ShareLaTeX contributors (GNU AGPL-3.0):

- `packages/latex-core/src/lezer-latex/` (`latex.grammar`, `tokens.mjs`)
- `packages/latex-core/src/lezer-bibtex/` (`bibtex.grammar`, `highlight.mjs`, `tokens.mjs`)
- `packages/latex-core/src/log-parser/` (`latex-log-parser.ts`, `bib-log-parser.ts`)
- `packages/latex-core/src/synctex/synctex-parser.ts` (adapted from `services/clsi/app/js/SynctexOutputParser.js`)
- `packages/latex-core/src/language/` (adapted from Overleaf CodeMirror 6 LaTeX/BibTeX language definitions)
- `packages/web/src/overleaf/stylesheets/` (Overleaf CE SCSS foundations, Bootstrap 5 overrides, and IDE/Dashboard/Auth stylesheets)
- `packages/web/src/overleaf/cm6-themes/` & `packages/web/src/overleaf/cm6-theme.ts` (Overleaf CodeMirror 6 themes and `classHighlighter`)

---

## 5. Third-Party Open-Source Fonts & Libraries

Bundled open-source fonts under `packages/web/src/overleaf/fonts/` retain their respective licenses (`OFL.txt`, `LICENSE.txt`, `LICENSE.md`):
- **Inter** (SIL Open Font License 1.1)
- **Noto Sans & Noto Serif** (SIL Open Font License 1.1)
- **DM Mono** (SIL Open Font License 1.1)
- **Lato** (SIL Open Font License 1.1)
- **Source Code Pro** (SIL Open Font License 1.1)
- **OpenDyslexic Mono** (SIL Open Font License 1.1)
- **Material Symbols Rounded** (Apache License 2.0)

Major third-party packages: CodeMirror 6 (MIT), Lezer (MIT), Yjs & y-protocols (MIT), PDF.js (Apache-2.0), Bootstrap 5 (MIT), Hono (MIT), React (MIT).
