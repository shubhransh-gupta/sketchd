import type { IncomingMessage, ServerResponse } from 'node:http';
import { readRequestBody } from './api/lib/github.js';
import {
  DEFAULT_TTL_HOURS,
  HttpError,
  MAX_TTL_HOURS,
  getDrawing,
  getStorageBackend,
  isUnchangedSince,
  saveDrawing,
} from './api/lib/storage.js';

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export function sketchdApiMiddleware() {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = req.url ?? '';

    if (url === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        storage: getStorageBackend(),
        repo: process.env.GITHUB_REPO ?? null,
        defaultTtlHours: DEFAULT_TTL_HOURS,
        maxTtlHours: MAX_TTL_HOURS,
      });
    }

    if (url === '/api/save' && req.method === 'POST') {
      try {
        const raw = await readRequestBody(req);
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return sendJson(res, 400, { error: 'Invalid JSON body' });
        }

        const result = await saveDrawing(parsed, { allowMemoryFallback: true });
        return sendJson(res, 200, result);
      } catch (error) {
        if (error instanceof HttpError) {
          return sendJson(res, error.statusCode, error.body);
        }
        const message = error instanceof Error ? error.message : 'Save failed';
        console.warn('[dev/api/save]', message);
        return sendJson(res, 503, { error: message });
      }
    }

    const drawingMatch = url.match(/^\/api\/drawings\/([^/?]+)/);
    if (drawingMatch && req.method === 'GET') {
      try {
        const id = decodeURIComponent(drawingMatch[1]);
        const parsedUrl = new URL(url, 'http://localhost');
        const since = parsedUrl.searchParams.get('since') ?? undefined;
        const outcome = await getDrawing(id, { allowMemoryFallback: true });

        if (outcome.status === 'not_found') {
          return sendJson(res, 404, { error: 'Drawing not found' });
        }
        if (outcome.status === 'expired') {
          return sendJson(res, 410, {
            error: 'Drawing expired',
            expired: true,
            expiresAt: outcome.expiresAt,
          });
        }
        if (isUnchangedSince(outcome.document, since)) {
          res.statusCode = 204;
          res.setHeader('Cache-Control', 'no-store');
          return res.end();
        }

        return sendJson(res, 200, outcome.document);
      } catch (error) {
        if (error instanceof HttpError) {
          return sendJson(res, error.statusCode, error.body);
        }
        const message = error instanceof Error ? error.message : 'Load failed';
        console.warn('[dev/api/drawings]', message);
        return sendJson(res, 503, { error: message });
      }
    }

    next();
  };
}
