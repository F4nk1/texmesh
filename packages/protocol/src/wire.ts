/**
 * Framing binario multiplexado sobre un único WebSocket por conexión.
 *
 * Formato big-endian:
 *   [0]       version (0x01)
 *   [1]       channel (WireChannel)
 *   [2]       subType (uint8)
 *   [3..4]    scopeLen (uint16)  -> projectId / docId / jobId UTF-8
 *   [5..N-1]  scope (UTF-8)
 *   [N..]     payload (bytes)
 */

export const WIRE_VERSION = 0x01;

export const WireChannel = {
  MANIFEST_SYNC: 0x01,
  DOC_SYNC: 0x02,
  AWARENESS: 0x03,
  ROOM_EVENT: 0x04,
  WORKER_RPC: 0x05,
  REPLICA_SYNC: 0x06,
  CONTROL: 0x07,
} as const;

export type WireChannel = (typeof WireChannel)[keyof typeof WireChannel];

export const SyncSubType = {
  SYNC_STEP_1: 0x01,
  SYNC_STEP_2: 0x02,
  UPDATE: 0x03,
  OPEN_DOC: 0x04,
  CLOSE_DOC: 0x05,
} as const;

export const WorkerSubType = {
  REGISTER: 0x01,
  JOB_DISPATCH: 0x02,
  JOB_LOG_CHUNK: 0x03,
  JOB_RESULT: 0x04,
  JOB_CANCEL: 0x05,
  HEARTBEAT: 0x06,
} as const;

export const ReplicaSubType = {
  HELLO: 0x01,
  PROJECT_LIST: 0x02,
  MANIFEST_SYNC: 0x03,
  DOC_SYNC: 0x04,
  BLOB_INVENTORY: 0x05,
  SNAPSHOT_META: 0x06,
  COMPILE_META: 0x07,
} as const;

export const ControlSubType = {
  PING: 0x01,
  PONG: 0x02,
  ERROR: 0x03,
  LEADER_CHANGED: 0x04,
} as const;

export interface WireFrame {
  channel: WireChannel;
  subType: number;
  scope: string;
  payload: Uint8Array;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export function encodeWireFrame(frame: WireFrame): Uint8Array {
  const scopeBytes = textEncoder.encode(frame.scope);
  if (scopeBytes.byteLength > 0xffff) {
    throw new Error(`[TeXMesh Wire] scope demasiado largo (${scopeBytes.byteLength} bytes)`);
  }
  const out = new Uint8Array(5 + scopeBytes.byteLength + frame.payload.byteLength);
  const view = new DataView(out.buffer);
  out[0] = WIRE_VERSION;
  out[1] = frame.channel;
  out[2] = frame.subType & 0xff;
  view.setUint16(3, scopeBytes.byteLength, false);
  out.set(scopeBytes, 5);
  out.set(frame.payload, 5 + scopeBytes.byteLength);
  return out;
}

export function decodeWireFrame(data: Uint8Array): WireFrame {
  if (data.byteLength < 5) {
    throw new Error(`[TeXMesh Wire] Trama truncada (${data.byteLength} bytes)`);
  }
  const version = data[0];
  if (version !== WIRE_VERSION) {
    throw new Error(`[TeXMesh Wire] Versión de protocolo no soportada: ${version}`);
  }
  const channel = data[1] as WireChannel;
  const subType = data[2] ?? 0;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const scopeLen = view.getUint16(3, false);
  if (5 + scopeLen > data.byteLength) {
    throw new Error('[TeXMesh Wire] Longitud de scope excede la trama');
  }
  const scope = scopeLen > 0 ? textDecoder.decode(data.subarray(5, 5 + scopeLen)) : '';
  const payload = data.subarray(5 + scopeLen);
  return { channel, subType, scope, payload };
}

export function encodeJsonPayload(value: unknown): Uint8Array {
  return textEncoder.encode(JSON.stringify(value));
}

export function decodeJsonPayload<T>(payload: Uint8Array): T {
  return JSON.parse(textDecoder.decode(payload)) as T;
}
