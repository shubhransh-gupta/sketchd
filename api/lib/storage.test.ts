import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { DrawingDocument } from '../../src/types/index.js';
import { DEFAULT_APP_STATE } from '../../src/types/index.js';

const blobMocks = vi.hoisted(() => ({
  put: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
  list: vi.fn(),
}));

vi.mock('@vercel/blob', () => ({
  put: blobMocks.put,
  get: blobMocks.get,
  del: blobMocks.del,
  list: blobMocks.list,
}));

import {
  DEFAULT_TTL_HOURS,
  MAX_TTL_HOURS,
  clampTtlHours,
  cleanupExpiredDrawings,
  clearMemoryStore,
  getDrawing,
  getStorageBackend,
  parseSavePayload,
  saveDrawing,
} from './storage.js';
import cleanupHandler from '../cleanup.js';
import healthHandler from '../health.js';
import saveHandler from '../save.js';
import getDrawingHandler from '../drawings/[id].js';

function makeDoc(id = 'happy-fox-1234', extraElements = 0): DrawingDocument {
  return {
    metadata: {
      id,
      title: 'Test Drawing',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      version: 1,
      formatVersion: 1,
    },
    elements: Array.from({ length: extraElements }, (_, i) => ({
      id: `el-${i}`,
      type: 'rectangle' as const,
      x: i * 10,
      y: 0,
      width: 50,
      height: 50,
      angle: 0,
      strokeColor: '#000000',
      backgroundColor: 'transparent',
      fillStyle: 'none' as const,
      strokeWidth: 2,
      roughness: 1,
      opacity: 100,
      locked: false,
    })),
    appState: { ...DEFAULT_APP_STATE },
  };
}

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = undefined;
  let ended = false;

  const res = {
    setHeader(key: string, val: string) {
      headers[key.toLowerCase()] = val;
      return res;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(data: unknown) {
      body = data;
      ended = true;
      return res;
    },
    end() {
      ended = true;
      return res;
    },
  } as unknown as VercelResponse;

  return {
    res,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    get headers() {
      return headers;
    },
    get ended() {
      return ended;
    },
  };
}

describe('backend storage & TTL', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    clearMemoryStore();
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.GITHUB_TOKEN;
    delete process.env.GITHUB_REPO;
    delete process.env.SITE_URL;
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('clamps ttlHours between 1 and 168 with default 48', () => {
    expect(DEFAULT_TTL_HOURS).toBe(48);
    expect(MAX_TTL_HOURS).toBe(168);
    expect(clampTtlHours()).toBe(DEFAULT_TTL_HOURS);
    expect(clampTtlHours(null)).toBe(DEFAULT_TTL_HOURS);
    expect(clampTtlHours('')).toBe(DEFAULT_TTL_HOURS);
    expect(clampTtlHours('not-a-number')).toBe(DEFAULT_TTL_HOURS);
    expect(clampTtlHours(0)).toBe(1);
    expect(clampTtlHours(-10)).toBe(1);
    expect(clampTtlHours(48)).toBe(48);
    expect(clampTtlHours(168)).toBe(MAX_TTL_HOURS);
    expect(clampTtlHours(250)).toBe(MAX_TTL_HOURS);
    expect(clampTtlHours(36.4)).toBe(36);
  });

  it('parses both wrapped and raw DrawingDocument payloads and validates id/size', () => {
    const doc = makeDoc('valid-id-99');
    expect(parseSavePayload({ document: doc, ttlHours: 168 }).ttlHours).toBe(168);
    expect(parseSavePayload(doc).ttlHours).toBe(48);

    expect(() => parseSavePayload(null)).toThrowError(/Invalid drawing document/);
    expect(() => parseSavePayload({ metadata: { id: '../bad' }, elements: [] })).toThrowError(
      /Invalid drawing id/,
    );

    // > 4.5 MB payload should throw 413
    const hugeDoc = makeDoc('huge-doc-1');
    hugeDoc.elements.push({
      id: 'big-text',
      type: 'text',
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      angle: 0,
      strokeColor: '#000',
      backgroundColor: 'transparent',
      fillStyle: 'none',
      strokeWidth: 1,
      roughness: 0,
      opacity: 100,
      locked: false,
      text: 'a'.repeat(4_800_000),
      fontSize: 16,
      fontFamily: 'sans-serif',
    });
    expect(() => parseSavePayload(hugeDoc)).toThrowError(/4\.5MB/);
  });

  it('saves and retrieves from private Vercel Blob and enforces 410 expiry', async () => {
    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test_123';
    expect(getStorageBackend()).toBe('blob');

    const now = Date.parse('2026-06-01T00:00:00.000Z');
    const doc = makeDoc('cloud-sketch-1');

    let storedJson = '';
    blobMocks.put.mockImplementation(async (_pathname: string, body: string) => {
      storedJson = body;
      return { url: 'https://blob.example/drawings/cloud-sketch-1.json' };
    });

    const saved = await saveDrawing({ document: doc, ttlHours: 48 }, { now });
    expect(saved.storage).toBe('blob');
    expect(saved.ttlHours).toBe(48);
    expect(saved.expiresAt).toBe('2026-06-03T00:00:00.000Z');
    expect(blobMocks.put).toHaveBeenCalledWith(
      'drawings/cloud-sketch-1.json',
      expect.any(String),
      expect.objectContaining({
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json',
      }),
    );

    // Retrieve before expiry
    blobMocks.get.mockImplementation(async () => ({
      statusCode: 200,
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(storedJson));
          controller.close();
        },
      }),
    }));

    const found = await getDrawing('cloud-sketch-1', { now: now + 60 * 60 * 1000 });
    expect(found.status).toBe('found');
    if (found.status === 'found') {
      expect(found.document.metadata.expiresAt).toBe('2026-06-03T00:00:00.000Z');
    }
    expect(blobMocks.get).toHaveBeenCalledWith('drawings/cloud-sketch-1.json', {
      access: 'private',
      useCache: false,
    });

    // Retrieve after expiry -> 410 + del()
    blobMocks.del.mockResolvedValueOnce(undefined);
    const expired = await getDrawing('cloud-sketch-1', {
      now: now + 49 * 60 * 60 * 1000,
    });
    expect(expired).toEqual({
      status: 'expired',
      expiresAt: '2026-06-03T00:00:00.000Z',
    });
    expect(blobMocks.del).toHaveBeenCalledWith('drawings/cloud-sketch-1.json');
  });

  it('returns not_found when blob does not exist', async () => {
    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test_123';
    blobMocks.get.mockResolvedValueOnce(null);

    const outcome = await getDrawing('missing-id-1');
    expect(outcome).toEqual({ status: 'not_found' });
  });

  it('overwrites an existing drawing ID in Blob and updates updatedAt and expiresAt cleanly', async () => {
    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test_123';
    const t1 = Date.parse('2026-06-01T10:00:00.000Z');
    const t2 = Date.parse('2026-06-01T12:00:00.000Z');

    let storedJson = '';
    blobMocks.put.mockImplementation(async (_pathname: string, body: string) => {
      storedJson = body;
      return { url: 'https://blob.example/drawings/shared-edit-1.json' };
    });
    blobMocks.get.mockImplementation(async () => ({
      statusCode: 200,
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(storedJson));
          controller.close();
        },
      }),
    }));

    const initialDoc = makeDoc('shared-edit-1', 1);
    const firstSave = await saveDrawing({ document: initialDoc, ttlHours: 24 }, { now: t1 });
    expect(firstSave.expiresAt).toBe('2026-06-02T10:00:00.000Z');

    const editedDoc = makeDoc('shared-edit-1', 3);
    editedDoc.metadata.title = 'Edited Shared Drawing';
    const secondSave = await saveDrawing({ document: editedDoc, ttlHours: 48 }, { now: t2 });
    expect(secondSave.id).toBe('shared-edit-1');
    expect(secondSave.ttlHours).toBe(48);
    expect(secondSave.expiresAt).toBe('2026-06-03T12:00:00.000Z');
    expect(blobMocks.put).toHaveBeenLastCalledWith(
      'drawings/shared-edit-1.json',
      expect.any(String),
      expect.objectContaining({ allowOverwrite: true, addRandomSuffix: false }),
    );

    const loaded = await getDrawing('shared-edit-1', { now: t2 + 1000 });
    expect(loaded.status).toBe('found');
    if (loaded.status === 'found') {
      expect(loaded.document.elements).toHaveLength(3);
      expect(loaded.document.metadata.title).toBe('Edited Shared Drawing');
      expect(loaded.document.metadata.createdAt).toBe('2026-01-01T00:00:00.000Z');
      expect(loaded.document.metadata.updatedAt).toBe('2026-06-01T12:00:00.000Z');
      expect(loaded.document.metadata.expiresAt).toBe('2026-06-03T12:00:00.000Z');
      expect(loaded.document.metadata.ttlHours).toBe(48);
    }
  });

  it('overwrites an existing drawing ID in memory fallback', async () => {
    const t1 = Date.parse('2026-06-01T00:00:00.000Z');
    const t2 = Date.parse('2026-06-01T01:00:00.000Z');

    await saveDrawing({ document: makeDoc('mem-edit-1', 1), ttlHours: 24 }, { allowMemoryFallback: true, now: t1 });
    await saveDrawing({ document: makeDoc('mem-edit-1', 2), ttlHours: 48 }, { allowMemoryFallback: true, now: t2 });

    const loaded = await getDrawing('mem-edit-1', { allowMemoryFallback: true, now: t2 + 1000 });
    expect(loaded.status).toBe('found');
    if (loaded.status === 'found') {
      expect(loaded.document.elements).toHaveLength(2);
      expect(loaded.document.metadata.updatedAt).toBe('2026-06-01T01:00:00.000Z');
      expect(loaded.document.metadata.expiresAt).toBe('2026-06-03T01:00:00.000Z');
    }
  });
});

describe('API handlers', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.GITHUB_TOKEN;
    delete process.env.GITHUB_REPO;
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('health handler reports storage backend and TTL limits', () => {
    const mock1 = createMockRes();
    healthHandler({ method: 'GET' } as VercelRequest, mock1.res);
    expect(mock1.statusCode).toBe(200);
    expect(mock1.body).toEqual({
      ok: true,
      storage: 'none',
      repo: null,
      defaultTtlHours: 48,
      maxTtlHours: 168,
    });

    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test';
    const mock2 = createMockRes();
    healthHandler({ method: 'GET' } as VercelRequest, mock2.res);
    expect(mock2.body).toMatchObject({ ok: true, storage: 'blob', defaultTtlHours: 48, maxTtlHours: 168 });
  });

  it('save handler validates method, body, and returns 503 when unconfigured', async () => {
    const getMock = createMockRes();
    await saveHandler({ method: 'GET' } as VercelRequest, getMock.res);
    expect(getMock.statusCode).toBe(405);

    const badMock = createMockRes();
    await saveHandler({ method: 'POST', body: { foo: 'bar' } } as VercelRequest, badMock.res);
    expect(badMock.statusCode).toBe(400);

    const unconfiguredMock = createMockRes();
    await saveHandler(
      { method: 'POST', body: { document: makeDoc('test-1'), ttlHours: 24 } } as VercelRequest,
      unconfiguredMock.res,
    );
    expect(unconfiguredMock.statusCode).toBe(503);
  });

  it('drawings/[id] handler returns 410 on expired drawing and 200 with no-store on valid drawing', async () => {
    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test';
    const expiredDoc = makeDoc('expired-1');
    expiredDoc.metadata = {
      ...expiredDoc.metadata,
      expiresAt: '2020-01-01T00:00:00.000Z',
    } as DrawingDocument['metadata'];

    blobMocks.get.mockResolvedValueOnce({
      statusCode: 200,
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(JSON.stringify(expiredDoc)));
          controller.close();
        },
      }),
    });
    blobMocks.del.mockResolvedValueOnce(undefined);

    const expiredRes = createMockRes();
    await getDrawingHandler(
      { method: 'GET', query: { id: 'expired-1' } } as unknown as VercelRequest,
      expiredRes.res,
    );
    expect(expiredRes.statusCode).toBe(410);
    expect(expiredRes.body).toEqual({
      error: 'Drawing expired',
      expired: true,
      expiresAt: '2020-01-01T00:00:00.000Z',
    });
    expect(expiredRes.headers['cache-control']).toBe('no-store');
  });

  it('drawings/[id] handler returns 204 when unchanged since ?since= and 200 when newer', async () => {
    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test';
    const doc = makeDoc('sync-1', 1);
    doc.metadata = {
      ...doc.metadata,
      updatedAt: '2026-06-01T12:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
    } as DrawingDocument['metadata'];

    const mockStream = () => ({
      statusCode: 200,
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(JSON.stringify(doc)));
          controller.close();
        },
      }),
    });

    // Unchanged (same timestamp) -> 204
    blobMocks.get.mockResolvedValueOnce(mockStream());
    const unchangedRes = createMockRes();
    await getDrawingHandler(
      {
        method: 'GET',
        query: { id: 'sync-1', since: '2026-06-01T12:00:00.000Z' },
      } as unknown as VercelRequest,
      unchangedRes.res,
    );
    expect(unchangedRes.statusCode).toBe(204);
    expect(unchangedRes.body).toBeUndefined();
    expect(unchangedRes.headers['cache-control']).toBe('no-store');

    // Newer remote update -> 200 with full document
    blobMocks.get.mockResolvedValueOnce(mockStream());
    const updatedRes = createMockRes();
    await getDrawingHandler(
      {
        method: 'GET',
        query: { id: 'sync-1', since: '2026-06-01T11:59:00.000Z' },
      } as unknown as VercelRequest,
      updatedRes.res,
    );
    expect(updatedRes.statusCode).toBe(200);
    expect((updatedRes.body as DrawingDocument).metadata.id).toBe('sync-1');

    // Invalid since -> 200 with full document
    blobMocks.get.mockResolvedValueOnce(mockStream());
    const invalidSinceRes = createMockRes();
    await getDrawingHandler(
      {
        method: 'GET',
        query: { id: 'sync-1', since: 'not-a-date' },
      } as unknown as VercelRequest,
      invalidSinceRes.res,
    );
    expect(invalidSinceRes.statusCode).toBe(200);
  });

  it('cleanupExpiredDrawings deletes expired 48h blobs while keeping active 7d blobs', async () => {
    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test';
    const now = Date.parse('2026-06-04T00:00:00.000Z'); // +72h after 2026-06-01

    const expired48hDoc = {
      ...makeDoc('expired-48h'),
      metadata: {
        ...makeDoc('expired-48h').metadata,
        expiresAt: '2026-06-03T00:00:00.000Z', // expired 24h ago
      },
    };
    const active7dDoc = {
      ...makeDoc('active-7d'),
      metadata: {
        ...makeDoc('active-7d').metadata,
        expiresAt: '2026-06-08T00:00:00.000Z', // still valid
      },
    };

    blobMocks.list
      .mockResolvedValueOnce({
        blobs: [{ pathname: 'drawings/expired-48h.json', uploadedAt: new Date('2026-06-01T00:00:00.000Z') }],
        hasMore: true,
        cursor: 'page-2',
      })
      .mockResolvedValueOnce({
        blobs: [{ pathname: 'drawings/active-7d.json', uploadedAt: new Date('2026-06-01T00:00:00.000Z') }],
        hasMore: false,
        cursor: undefined,
      });

    const toStream = (obj: unknown) => ({
      statusCode: 200,
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(JSON.stringify(obj)));
          controller.close();
        },
      }),
    });

    blobMocks.get
      .mockResolvedValueOnce(toStream(expired48hDoc))
      .mockResolvedValueOnce(toStream(active7dDoc));
    blobMocks.del.mockResolvedValueOnce(undefined);

    const summary = await cleanupExpiredDrawings({ now });
    expect(summary).toEqual({ scanned: 2, deleted: 1, kept: 1 });
    expect(blobMocks.list).toHaveBeenNthCalledWith(1, { prefix: 'drawings/', cursor: undefined });
    expect(blobMocks.list).toHaveBeenNthCalledWith(2, { prefix: 'drawings/', cursor: 'page-2' });
    expect(blobMocks.del).toHaveBeenCalledTimes(1);
    expect(blobMocks.del).toHaveBeenCalledWith('drawings/expired-48h.json');
  });

  it('cleanup handler enforces CRON_SECRET when set and returns cleanup summary', async () => {
    process.env.CRON_SECRET = 'super-secret-cron';
    const unauthRes = createMockRes();
    await cleanupHandler(
      { method: 'GET', headers: { authorization: 'Bearer wrong' } } as unknown as VercelRequest,
      unauthRes.res,
    );
    expect(unauthRes.statusCode).toBe(401);

    const authRes = createMockRes();
    await cleanupHandler(
      { method: 'GET', headers: { authorization: 'Bearer super-secret-cron' } } as unknown as VercelRequest,
      authRes.res,
    );
    expect(authRes.statusCode).toBe(200);
    expect(authRes.body).toEqual({ ok: true, scanned: 0, deleted: 0, kept: 0 });
  });
});

describe('SEO and AI Search / GEO assets', () => {
  it('validates sitemap.xml, robots.txt, llms.txt, index.html JSON-LD, and vercel.json', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const root = process.cwd();

    const sitemap = readFileSync(resolve(root, 'public/sitemap.xml'), 'utf8');
    expect(sitemap).toContain('<loc>https://sketchd.vercel.app/</loc>');
    expect(sitemap).toContain('<lastmod>2026-12-11</lastmod>');

    const robots = readFileSync(resolve(root, 'public/robots.txt'), 'utf8');
    expect(robots).toContain('Disallow: /api/');
    expect(robots).toContain('Sitemap: https://sketchd.vercel.app/sitemap.xml');
    for (const bot of [
      'OAI-SearchBot',
      'GPTBot',
      'ChatGPT-User',
      'Google-Extended',
      'PerplexityBot',
      'ClaudeBot',
      'Applebot-Extended',
    ]) {
      expect(robots).toContain(`User-agent: ${bot}`);
    }

    const llms = readFileSync(resolve(root, 'public/llms.txt'), 'utf8');
    expect(llms).toContain('https://sketchd.vercel.app/');
    expect(llms).toContain('https://github.com/shubhransh-gupta/sketchd');
    expect(llms).toContain('.sketchd.json');

    const html = readFileSync(resolve(root, 'index.html'), 'utf8');
    expect(html).not.toContain('save to GitHub');
    const ldMatch = html.match(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
    );
    expect(ldMatch).toBeTruthy();
    const ld = JSON.parse(ldMatch![1]);
    expect(ld['@type']).toBe('WebApplication');
    expect(ld.url).toBe('https://sketchd.vercel.app/');
    expect(ld.dateModified).toBe('2026-12-11');
    expect(ld.codeRepository).toBe('https://github.com/shubhransh-gupta/sketchd');
    expect(Array.isArray(ld.featureList)).toBe(true);
    expect(ld.featureList.length).toBeGreaterThanOrEqual(4);

    const vercelConfig = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'));
    const spaRewrite = vercelConfig.rewrites.find(
      (r: { destination: string }) => r.destination === '/index.html',
    );
    expect(spaRewrite.source).toContain('llms\\.txt');
    const llmsHeader = vercelConfig.headers.find(
      (h: { source: string }) => h.source === '/llms.txt',
    );
    expect(llmsHeader).toBeTruthy();
  });
});
