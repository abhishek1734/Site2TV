import {
  deleteUserApkBuild,
  extractBearerToken,
  getSupabaseConfig,
  getUserFromRequest,
  listUserApkBuilds
} from './_lib/supabase.mjs';

export default async function handler(req, res) {
  const cfg = getSupabaseConfig();
  if (!cfg.storageReady) {
    return res.status(503).json({ error: 'Account history is not configured yet.' });
  }

  const user = await getUserFromRequest(req);
  if (!user) {
    return res.status(401).json({ error: 'Please log in to view your APK history.' });
  }
  const userToken = extractBearerToken(req);

  if (req.method === 'GET') {
    try {
      const items = await listUserApkBuilds(user.id, userToken);
      return res.status(200).json({ items });
    } catch (err) {
      return res.status(502).json({ error: err.message || 'Could not load history.' });
    }
  }

  if (req.method === 'DELETE') {
    const id = String(req.query?.id || '').trim();
    if (!id) {
      return res.status(400).json({ error: 'Missing history item id.' });
    }
    try {
      const deleted = await deleteUserApkBuild(user.id, id);
      if (!deleted) {
        return res.status(404).json({ error: 'History item not found.' });
      }
      return res.status(200).json({ ok: true });
    } catch (err) {
      return res.status(502).json({ error: err.message || 'Could not delete item.' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
