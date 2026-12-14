/**
 * Parser de salida de `synctex view` y `synctex edit`,
 * adaptado a TypeScript puro (compatible con Node.js y navegador)
 * a partir de Overleaf CE `services/clsi/app/js/SynctexOutputParser.js`.
 */

import type { SynctexForwardBox, SynctexInverseLocation } from '@texmesh/protocol';

function splitLine(line: string): [string, string] {
  const splitIndex = line.indexOf(':');
  if (splitIndex === -1) {
    return ['', line];
  }
  return [line.slice(0, splitIndex).trim(), line.slice(splitIndex + 1).trim()];
}

function normalizeRelative(value: string, baseDir?: string): string {
  let normalized = value
    .replace(/\\/g, '/')
    .replace(/\/\.\/+/g, '/')
    .replace(/^\/work\/\.\//, '')
    .replace(/^\/work\//, '');
  if (baseDir) {
    const cleanBase = baseDir.replace(/\\/g, '/').replace(/\/+$/, '');
    if (normalized.startsWith(cleanBase + '/')) {
      normalized = normalized.slice(cleanBase.length + 1);
    }
  }
  return normalized.replace(/^\.\//, '');
}

function parseRecords<T extends object>(
  output: string,
  processLine: (record: Partial<T>, label: string, value: string) => void
): Partial<T>[] {
  const lines = output.split(/\r?\n/);
  let current: Partial<T> | null = null;
  const records: Partial<T>[] = [];
  for (const line of lines) {
    const [label, value] = splitLine(line);
    if (label === 'Output') {
      current = {};
      records.push(current);
      continue;
    }
    if (!current) continue;
    processLine(current, label, value);
  }
  return records;
}

export function parseSynctexViewOutput(output: string): SynctexForwardBox[] {
  const raw = parseRecords<SynctexForwardBox>(output, (record, label, value) => {
    switch (label) {
      case 'Page': {
        const v = parseInt(value, 10);
        if (!Number.isNaN(v)) record.page = v;
        break;
      }
      case 'h': {
        const v = parseFloat(value);
        if (!Number.isNaN(v)) record.h = v;
        break;
      }
      case 'v': {
        const v = parseFloat(value);
        if (!Number.isNaN(v)) record.v = v;
        break;
      }
      case 'W': {
        const v = parseFloat(value);
        if (!Number.isNaN(v)) record.width = v;
        break;
      }
      case 'H': {
        const v = parseFloat(value);
        if (!Number.isNaN(v)) record.height = v;
        break;
      }
    }
  });

  return raw.filter(
    (r): r is SynctexForwardBox =>
      typeof r.page === 'number' &&
      typeof r.h === 'number' &&
      typeof r.v === 'number' &&
      typeof r.width === 'number' &&
      typeof r.height === 'number'
  );
}

export function parseSynctexEditOutput(
  output: string,
  baseDir?: string
): SynctexInverseLocation[] {
  const raw = parseRecords<SynctexInverseLocation>(output, (record, label, value) => {
    switch (label) {
      case 'Input':
        record.file = normalizeRelative(value, baseDir);
        break;
      case 'Line': {
        const v = parseInt(value, 10);
        if (!Number.isNaN(v)) record.line = v;
        break;
      }
      case 'Column': {
        const v = parseInt(value, 10);
        if (!Number.isNaN(v)) record.column = v;
        break;
      }
    }
  });

  return raw
    .filter((r): r is SynctexInverseLocation => typeof r.file === 'string' && typeof r.line === 'number')
    .map((r) => ({
      file: r.file,
      line: r.line,
      column: typeof r.column === 'number' && r.column >= 0 ? r.column : 0,
    }));
}
