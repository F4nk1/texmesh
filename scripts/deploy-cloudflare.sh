#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# Cargar EDGE_URL desde .env si existe
if [[ -f ".env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
fi

EDGE_URL="${EDGE_URL:-https://edge.cocorium.online}"
echo "==> [1/5] Compilando paquetes compartidos (protocol + latex-core + edge)..."
npm run build -w @texmesh/protocol
npm run build -w @texmesh/latex-core
npm run build -w @texmesh/edge

echo "==> [2/5] Desplegando Edge Worker (Cloudflare Workers + D1)..."
(cd packages/edge && npx wrangler deploy)

echo "==> [3/5] Compilando Frontend Web con VITE_EDGE_URL=${EDGE_URL}..."
VITE_EDGE_URL="$EDGE_URL" npm run build -w @texmesh/web

echo "==> [4/5] Desplegando Frontend Web en Cloudflare Workers (Assets)..."
(cd packages/web && npx wrangler deploy)

echo "==> [5/5] Verificando /health en ${EDGE_URL}..."
curl -fsS "${EDGE_URL}/health"
echo ""
echo "✅ Deploy completo de TeXMesh Edge + Web finalizado."
