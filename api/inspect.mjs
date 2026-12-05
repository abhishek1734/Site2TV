import { inspectWebsite } from './_lib/urlInspector.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const result = await inspectWebsite(body.url);
    return res.status(200).json(result);
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Invalid URL' });
  }
}
