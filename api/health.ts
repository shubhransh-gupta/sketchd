import type { VercelRequest, VercelResponse } from '@vercel/node';
import { DEFAULT_TTL_HOURS, MAX_TTL_HOURS, getStorageBackend } from './lib/storage.js';

export default function handler(_req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    storage: getStorageBackend(),
    repo: process.env.GITHUB_REPO ?? null,
    defaultTtlHours: DEFAULT_TTL_HOURS,
    maxTtlHours: MAX_TTL_HOURS,
  });
}
