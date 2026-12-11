import type { VercelRequest, VercelResponse } from '@vercel/node';
import { HttpError, getDrawing } from '../lib/storage.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawId = req.query.id;
  const id = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!id) {
    return res.status(400).json({ error: 'Missing drawing id' });
  }

  try {
    const outcome = await getDrawing(id);
    res.setHeader('Cache-Control', 'no-store');

    if (outcome.status === 'not_found') {
      return res.status(404).json({ error: 'Drawing not found' });
    }

    if (outcome.status === 'expired') {
      return res.status(410).json({
        error: 'Drawing expired',
        expired: true,
        expiresAt: outcome.expiresAt,
      });
    }

    return res.status(200).json(outcome.document);
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.statusCode).json(error.body);
    }
    const message = error instanceof Error ? error.message : 'Load failed';
    console.error('[api/drawings]', message);
    return res.status(503).json({ error: message });
  }
}
