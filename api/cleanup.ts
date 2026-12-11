import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cleanupExpiredDrawings } from './lib/storage.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const authHeader = req.headers?.authorization;
    if (authHeader !== `Bearer ${cronSecret}`) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
  }

  try {
    const result = await cleanupExpiredDrawings();
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Cleanup failed';
    console.error('[api/cleanup]', message);
    return res.status(500).json({ error: message });
  }
}
