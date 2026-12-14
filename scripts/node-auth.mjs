#!/usr/bin/env node
/**
 * Bootstrap interactivo de NODE_AUTH_TOKEN (token revocable de 1 año) para tu archivo .env.
 * Uso: npm run node:auth
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const rootDir = path.resolve(import.meta.dirname, '..');
const envPath = path.join(rootDir, '.env');

function readEnvValue(envText, key) {
  const m = envText.match(new RegExp(`^${key}=(.*)$`, 'm'));
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
}

function upsertEnvValue(envText, key, value) {
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, 'm');
  if (re.test(envText)) return envText.replace(re, line);
  const sep = envText.endsWith('\n') || envText.length === 0 ? '' : '\n';
  return `${envText}${sep}${line}\n`;
}

const existingEnv = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
const defaultEdge = readEnvValue(existingEnv, 'EDGE_URL') || 'https://edge.cocorium.online';
const defaultNodeId = readEnvValue(existingEnv, 'NODE_ID') || 'node-main';

const rl = readline.createInterface({ input, output });
try {
  console.log('\n=== TeXMesh — Generador de NODE_AUTH_TOKEN (1 año, revocable) ===\n');
  const edgeUrl = ((await rl.question(`EDGE_URL [${defaultEdge}]: `)).trim() || defaultEdge).replace(
    /\/+$/,
    ''
  );
  const email = (await rl.question('Email de tu cuenta Host/Admin: ')).trim();
  const password = (await rl.question('Contraseña: ')).trim();
  const label = (await rl.question(`Etiqueta / NODE_ID [${defaultNodeId}]: `)).trim() || defaultNodeId;

  if (!email || !password) {
    console.error('❌ Email y contraseña requeridos.');
    process.exit(1);
  }

  const loginRes = await fetch(`${edgeUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const loginData = await loginRes.json();
  if (!loginRes.ok) {
    console.error(`❌ Error iniciando sesión (HTTP ${loginRes.status}):`, loginData.error ?? loginData);
    process.exit(1);
  }

  const mintRes = await fetch(`${edgeUrl}/api/nodes/tokens`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${loginData.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ label, ttlDays: 365 }),
  });
  const mintData = await mintRes.json();
  if (!mintRes.ok) {
    console.error(`❌ Error generando token de host (HTTP ${mintRes.status}):`, mintData.error ?? mintData);
    process.exit(1);
  }

  let nextEnv = existingEnv;
  nextEnv = upsertEnvValue(nextEnv, 'EDGE_URL', edgeUrl);
  nextEnv = upsertEnvValue(nextEnv, 'NODE_ID', label);
  nextEnv = upsertEnvValue(nextEnv, 'NODE_AUTH_TOKEN', mintData.token);
  fs.writeFileSync(envPath, nextEnv, 'utf8');

  console.log(`\n✅ NODE_AUTH_TOKEN guardado en ${envPath} (expira en 365 días, id=${mintData.record.id}).`);
  console.log('   Siguiente paso para levantar el nodo + túnel en Docker:');
  console.log('     npm run docker:up          # usando data/cloudflared.yml + ~/.cloudflared');
  console.log('     npm run docker:up:token    # usando CF_TUNNEL_TOKEN en .env\n');
} finally {
  rl.close();
}
