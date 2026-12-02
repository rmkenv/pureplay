import type { VercelRequest, VercelResponse } from '@vercel/node';
import { run } from '../../src/runner.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.CRON_SECRET;
  const supplied = req.headers.authorization?.replace(/^Bearer\s+/i, '') || '';
  if (!secret || supplied !== secret) return res.status(401).json({ error: 'Unauthorized' });
  const kind = req.query.kind === 'weekly' ? 'weekly' : req.query.kind === 'daily' ? 'daily' : null;
  if (!kind) return res.status(400).json({ error: 'Use /api/run/daily or /api/run/weekly' });
  try {
    const result = await run(kind);
    return res.status(200).json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
}
