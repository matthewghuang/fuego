import { isRecord } from '../engine/guards';
import type { ParamValues } from '../engine/types';

export interface SharedScenarioPayload {
  v: 1;
  name?: string;
  code: string;
  params?: ParamValues;
  runs?: number;
}

const HASH_PREFIX = '#s=';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): Uint8Array {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function gzipBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') return input;
  const stream = new Blob([input as unknown as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

async function gunzipBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') return input;
  const stream = new Blob([input as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

export async function encodeSharedScenario(payload: SharedScenarioPayload): Promise<string> {
  const json = JSON.stringify(payload);
  const raw = new TextEncoder().encode(json);
  const useGzip = typeof CompressionStream !== 'undefined';
  const bytes = useGzip ? await gzipBytes(raw) : raw;
  const prefix = useGzip ? 'z.' : 'r.';
  return `${HASH_PREFIX}${prefix}${toBase64Url(bytes)}`;
}

export async function decodeSharedScenario(hash: string): Promise<SharedScenarioPayload | null> {
  if (!hash || !hash.startsWith(HASH_PREFIX)) return null;
  const body = hash.slice(HASH_PREFIX.length).trim();
  if (!body) return null;

  try {
    let rawBytes: Uint8Array;
    if (body.startsWith('z.')) {
      rawBytes = await gunzipBytes(fromBase64Url(body.slice(2)));
    } else if (body.startsWith('r.')) {
      rawBytes = fromBase64Url(body.slice(2));
    } else {
      rawBytes = fromBase64Url(body);
    }
    const text = new TextDecoder().decode(rawBytes);
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || typeof parsed.code !== 'string') return null;
    let params: ParamValues | undefined;
    if (isRecord(parsed.params)) {
      const clean: ParamValues = {};
      for (const [k, v] of Object.entries(parsed.params)) {
        if (typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string') {
          clean[k] = v;
        }
      }
      if (Object.keys(clean).length > 0) params = clean;
    }
    return {
      v: 1,
      code: parsed.code,
      ...(typeof parsed.name === 'string' ? { name: parsed.name } : {}),
      ...(params && Object.keys(params).length > 0 ? { params } : {}),
      ...(typeof parsed.runs === 'number' && [1, 100, 1000].includes(parsed.runs)
        ? { runs: parsed.runs }
        : {}),
    };
  } catch {
    return null;
  }
}

export async function buildShareUrl(payload: SharedScenarioPayload): Promise<string> {
  const hash = await encodeSharedScenario(payload);
  const base = `${window.location.origin}${window.location.pathname}${window.location.search}`;
  return `${base}${hash}`;
}
