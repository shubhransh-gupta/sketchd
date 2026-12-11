import { del, get, list, put } from '@vercel/blob';
import type { DrawingDocument, DrawingMetadata } from '../../src/types/index.js';
import { getDrawingFromGitHub, getGitHubConfig, saveDrawingToGitHub } from './github.js';

export const DEFAULT_TTL_HOURS = 48;
export const MAX_TTL_HOURS = 168;
export const MIN_TTL_HOURS = 1;
export const MAX_DOCUMENT_BYTES = Math.floor(4.5 * 1024 * 1024); // 4.5 MB
export const VALID_DRAWING_ID_RE = /^[a-z0-9-]+$/i;

export type StorageBackend = 'blob' | 'github' | 'none';
export type ActiveStorageBackend = 'blob' | 'github' | 'memory';

export interface StoredDrawingMetadata extends DrawingMetadata {
  expiresAt?: string;
  ttlHours?: number;
}

export interface StoredDrawingDocument extends Omit<DrawingDocument, 'metadata'> {
  metadata: StoredDrawingMetadata;
}

export interface SaveDrawingInput {
  document: StoredDrawingDocument;
  ttlHours?: number;
}

export interface SaveDrawingResult {
  success: true;
  id: string;
  url: string;
  expiresAt: string;
  ttlHours: number;
  storage: ActiveStorageBackend;
}

export type GetDrawingOutcome =
  | { status: 'found'; document: StoredDrawingDocument }
  | { status: 'not_found' }
  | { status: 'expired'; expiresAt: string };

export class HttpError extends Error {
  readonly statusCode: number;
  readonly body: Record<string, unknown>;

  constructor(statusCode: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.body = { error: message, ...extra };
  }
}

interface MemoryEntry {
  document: StoredDrawingDocument;
}

const memoryStore = new Map<string, MemoryEntry>();

export function clearMemoryStore(): void {
  memoryStore.clear();
}

export function getStorageBackend(): StorageBackend {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    return 'blob';
  }
  if (getGitHubConfig()) {
    return 'github';
  }
  return 'none';
}

export function clampTtlHours(raw?: unknown): number {
  if (raw === undefined || raw === null || raw === '') {
    return DEFAULT_TTL_HOURS;
  }
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) {
    return DEFAULT_TTL_HOURS;
  }
  const rounded = Math.round(num);
  return Math.min(MAX_TTL_HOURS, Math.max(MIN_TTL_HOURS, rounded));
}

export function isValidDrawingId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && VALID_DRAWING_ID_RE.test(id);
}

export function parseSavePayload(body: unknown): {
  document: StoredDrawingDocument;
  ttlHours: number;
} {
  if (!body || typeof body !== 'object') {
    throw new HttpError(400, 'Invalid drawing document');
  }

  const record = body as Record<string, unknown>;
  const isWrapped = 'document' in record && record.document !== undefined;
  const doc = (isWrapped ? record.document : record) as StoredDrawingDocument | undefined;
  const rawTtl = isWrapped ? record.ttlHours : (record.ttlHours as unknown);

  if (!doc || typeof doc !== 'object' || !doc.metadata || !Array.isArray(doc.elements)) {
    throw new HttpError(400, 'Invalid drawing document');
  }

  if (!isValidDrawingId(doc.metadata.id)) {
    throw new HttpError(400, 'Invalid drawing id');
  }

  const serializedBytes = Buffer.byteLength(JSON.stringify(doc), 'utf-8');
  if (serializedBytes > MAX_DOCUMENT_BYTES) {
    throw new HttpError(413, 'Drawing exceeds maximum size of 4.5MB');
  }

  const ttlHours = clampTtlHours(rawTtl);
  return { document: doc, ttlHours };
}

function blobPathname(id: string): string {
  return `drawings/${id}.json`;
}

function buildShareUrl(id: string): string {
  const siteUrl = process.env.SITE_URL || 'https://sketchd.vercel.app';
  return `${siteUrl.replace(/\/$/, '')}/d/${id}`;
}

export async function saveDrawing(
  body: unknown,
  options?: { allowMemoryFallback?: boolean; now?: number },
): Promise<SaveDrawingResult> {
  const { document, ttlHours } = parseSavePayload(body);
  const now = options?.now ?? Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = new Date(now + ttlHours * 60 * 60 * 1000).toISOString();
  const id = document.metadata.id;

  const storedDoc: StoredDrawingDocument = {
    ...document,
    metadata: {
      ...document.metadata,
      id,
      createdAt: document.metadata.createdAt || nowIso,
      updatedAt: nowIso,
      expiresAt,
      ttlHours,
    },
  };

  const backend = getStorageBackend();

  if (backend === 'blob') {
    await put(blobPathname(id), JSON.stringify(storedDoc), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
      cacheControlMaxAge: 0,
    });
    return {
      success: true,
      id,
      url: buildShareUrl(id),
      expiresAt,
      ttlHours,
      storage: 'blob',
    };
  }

  if (backend === 'github') {
    const result = await saveDrawingToGitHub(storedDoc);
    return {
      success: true,
      id: result.id,
      url: result.url,
      expiresAt,
      ttlHours,
      storage: 'github',
    };
  }

  if (options?.allowMemoryFallback) {
    memoryStore.set(id, { document: storedDoc });
    return {
      success: true,
      id,
      url: buildShareUrl(id),
      expiresAt,
      ttlHours,
      storage: 'memory',
    };
  }

  throw new HttpError(
    503,
    'Cloud storage is not configured. Set BLOB_READ_WRITE_TOKEN or GITHUB_TOKEN and GITHUB_REPO.',
  );
}

function isExpired(expiresAt: string | undefined, now: number): boolean {
  if (!expiresAt) return false;
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) return false;
  return now > parsed;
}

export function isUnchangedSince(doc: StoredDrawingDocument, since?: string): boolean {
  if (!since) return false;
  const sinceMs = Date.parse(since);
  const updatedMs = Date.parse(doc.metadata?.updatedAt ?? '');
  if (Number.isNaN(sinceMs) || Number.isNaN(updatedMs)) return false;
  return updatedMs <= sinceMs;
}

export async function getDrawing(
  id: string,
  options?: { allowMemoryFallback?: boolean; now?: number },
): Promise<GetDrawingOutcome> {
  if (!isValidDrawingId(id)) {
    throw new HttpError(400, 'Invalid drawing id');
  }

  const now = options?.now ?? Date.now();
  const backend = getStorageBackend();

  if (backend === 'blob') {
    const pathname = blobPathname(id);
    const result = await get(pathname, { access: 'private', useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) {
      return { status: 'not_found' };
    }

    const raw = await new Response(result.stream).text();
    const doc = JSON.parse(raw) as StoredDrawingDocument;
    const expiresAt = doc.metadata?.expiresAt;

    if (isExpired(expiresAt, now) && expiresAt) {
      try {
        await del(pathname);
      } catch (err) {
        console.warn('[api/drawings] Failed to delete expired blob:', err);
      }
      return { status: 'expired', expiresAt };
    }

    return { status: 'found', document: doc };
  }

  if (backend === 'github') {
    const doc = (await getDrawingFromGitHub(id)) as StoredDrawingDocument | null;
    if (!doc) {
      return { status: 'not_found' };
    }
    const expiresAt = doc.metadata?.expiresAt;
    if (isExpired(expiresAt, now) && expiresAt) {
      return { status: 'expired', expiresAt };
    }
    return { status: 'found', document: doc };
  }

  if (options?.allowMemoryFallback) {
    const entry = memoryStore.get(id);
    if (!entry) {
      return { status: 'not_found' };
    }
    const expiresAt = entry.document.metadata?.expiresAt;
    if (isExpired(expiresAt, now) && expiresAt) {
      memoryStore.delete(id);
      return { status: 'expired', expiresAt };
    }
    return { status: 'found', document: entry.document };
  }

  throw new HttpError(
    503,
    'Cloud storage is not configured. Set BLOB_READ_WRITE_TOKEN or GITHUB_TOKEN and GITHUB_REPO.',
  );
}

export interface CleanupResult {
  scanned: number;
  deleted: number;
  kept: number;
}

export async function cleanupExpiredDrawings(options?: {
  now?: number;
}): Promise<CleanupResult> {
  if (getStorageBackend() !== 'blob') {
    return { scanned: 0, deleted: 0, kept: 0 };
  }

  const now = options?.now ?? Date.now();
  const maxAgeMs = MAX_TTL_HOURS * 60 * 60 * 1000;
  let scanned = 0;
  let deleted = 0;
  let kept = 0;
  let cursor: string | undefined;

  do {
    const page = await list({ prefix: 'drawings/', cursor });

    for (const blob of page.blobs) {
      scanned += 1;
      let shouldDelete = false;

      try {
        const result = await get(blob.pathname, { access: 'private', useCache: false });
        if (!result || result.statusCode !== 200 || !result.stream) {
          kept += 1;
          continue;
        }

        const raw = await new Response(result.stream).text();
        const doc = JSON.parse(raw) as StoredDrawingDocument;
        const expiresAt = doc.metadata?.expiresAt;

        if (expiresAt) {
          shouldDelete = isExpired(expiresAt, now);
        } else if (blob.uploadedAt) {
          shouldDelete = now - new Date(blob.uploadedAt).getTime() > maxAgeMs;
        }
      } catch (err) {
        console.warn('[api/cleanup] Failed to inspect blob:', blob.pathname, err);
        kept += 1;
        continue;
      }

      if (shouldDelete) {
        try {
          await del(blob.pathname);
          deleted += 1;
        } catch (err) {
          console.warn('[api/cleanup] Failed to delete expired blob:', blob.pathname, err);
          kept += 1;
        }
      } else {
        kept += 1;
      }
    }

    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);

  return { scanned, deleted, kept };
}
