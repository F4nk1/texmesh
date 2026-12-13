# ==============================================================================
# TeXMesh — Dockerfile Multi-Stage
#   target `lite`    : Nodo Sync / Líder sin TeXLive (~150 MB)
#   target `texlive` : Nodo completo con TeXLive + latexmk + bubblewrap
# ==============================================================================

FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/protocol/package.json packages/protocol/
COPY packages/latex-core/package.json packages/latex-core/
COPY packages/edge/package.json packages/edge/
COPY packages/node/package.json packages/node/
COPY packages/web/package.json packages/web/

RUN npm install

COPY packages ./packages
RUN npm run build

FROM node:22-bookworm-slim AS lite
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV DATA_DIR=/data
ENV WEB_DIST_DIR=/app/packages/web/dist

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/protocol/package.json ./packages/protocol/
COPY --from=builder /app/packages/protocol/dist ./packages/protocol/dist
COPY --from=builder /app/packages/latex-core/package.json ./packages/latex-core/
COPY --from=builder /app/packages/latex-core/dist ./packages/latex-core/dist
COPY --from=builder /app/packages/node/package.json ./packages/node/
COPY --from=builder /app/packages/node/dist ./packages/node/dist
COPY --from=builder /app/packages/web/dist ./packages/web/dist

RUN mkdir -p /data
EXPOSE 3000
CMD ["node", "packages/node/dist/cli.js"]

FROM lite AS texlive
RUN apt-get update && apt-get install -y --no-install-recommends \
    bubblewrap \
    latexmk \
    texlive-latex-base \
    texlive-latex-recommended \
    texlive-latex-extra \
    texlive-fonts-recommended \
    texlive-science \
    texlive-bibtex-extra \
    biber \
  && rm -rf /var/lib/apt/lists/*
