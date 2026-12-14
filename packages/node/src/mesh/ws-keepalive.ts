import type { WebSocket, WebSocketServer } from 'ws';

const ALIVE_SYMBOL = Symbol('texmeshWsAlive');

type KeepaliveSocket = WebSocket & { [ALIVE_SYMBOL]?: boolean };

/**
 * Mantiene vivos todos los WebSockets del servidor (/ws/project, /ws/replica, /ws/worker)
 * detrás de Cloudflare Tunnel (~100s de idle timeout) y limpia sockets medio abiertos.
 */
export function attachServerWsKeepalive(
  wss: WebSocketServer,
  intervalMs: number = 25_000
): () => void {
  const onConnection = (ws: WebSocket) => {
    const sock = ws as KeepaliveSocket;
    sock[ALIVE_SYMBOL] = true;
    ws.on('pong', () => {
      sock[ALIVE_SYMBOL] = true;
    });
  };

  wss.on('connection', onConnection);

  const timer = setInterval(() => {
    for (const raw of wss.clients) {
      const ws = raw as KeepaliveSocket;
      if (ws.readyState !== 1) continue;
      if (ws[ALIVE_SYMBOL] === false) {
        try {
          ws.terminate();
        } catch {}
        continue;
      }
      ws[ALIVE_SYMBOL] = false;
      try {
        ws.ping();
      } catch {
        try {
          ws.terminate();
        } catch {}
      }
    }
  }, intervalMs);
  timer.unref();

  return () => {
    clearInterval(timer);
    wss.off('connection', onConnection);
  };
}

/**
 * Keepalive cliente (para ReplicaClient y CompileWorkerClient hacia el Líder).
 */
export function attachClientWsKeepalive(
  ws: WebSocket,
  intervalMs: number = 25_000
): () => void {
  let alive = true;
  ws.on('pong', () => {
    alive = true;
  });

  const timer = setInterval(() => {
    if (ws.readyState !== 1) return;
    if (!alive) {
      try {
        ws.terminate();
      } catch {}
      return;
    }
    alive = false;
    try {
      ws.ping();
    } catch {
      try {
        ws.terminate();
      } catch {}
    }
  }, intervalMs);
  timer.unref();

  const stop = () => clearInterval(timer);
  ws.once('close', stop);
  ws.once('error', stop);
  return stop;
}
