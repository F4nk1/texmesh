import fs from 'node:fs';
import path from 'node:path';
import { TexMeshNodeServer } from './server.js';

// Cargar .env automáticamente desde cwd o raíz del monorepo si existe
for (const candidate of [path.resolve(process.cwd(), '.env'), path.resolve(process.cwd(), '../../.env')]) {
  if (fs.existsSync(candidate)) {
    try {
      process.loadEnvFile(candidate);
      break;
    } catch {}
  }
}

const server = new TexMeshNodeServer();
const { url } = await server.start();

console.log(
  `[TeXMesh Node] ${server.config.nodeId} escuchando en ${url} (role=${server.roleManager.getRole()}, edge=${server.config.edgeUrl})`
);

const shutdown = async () => {
  console.log('\n[TeXMesh Node] Cerrando con step-down ordenado...');
  await server.stop({ gracefulStepDown: true });
  process.exit(0);
};

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
