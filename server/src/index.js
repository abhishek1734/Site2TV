import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApkBuilder } from './apkBuilder.js';
import { deriveAppNameFromUrl, inspectWebsite, normalizeUrl } from './urlInspector.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WEB_DIR = process.env.WEB_DIR || path.resolve(ROOT_DIR, '..', 'web');
const PORT = Number(process.env.PORT || 3000);

const builder = new ApkBuilder({
  templateApkPath: process.env.TEMPLATE_APK_PATH || path.join(ROOT_DIR, 'template', 'template.apk'),
  workDir: process.env.WORK_DIR || path.join(ROOT_DIR, 'work'),
  keystorePath: process.env.KEYSTORE_PATH || '',
  keystorePass: process.env.KEYSTORE_PASS || 'site2tv-change-me',
  keyAlias: process.env.KEY_ALIAS || 'site2tv',
  ttlMinutes: Number(process.env.BUILD_TTL_MINUTES || 60)
});

function createRateLimiter({ windowMs, maxRequests }) {
  const hits = new Map();
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, timestamps] of hits.entries()) {
      const active = timestamps.filter((t) => t > cutoff);
      if (active.length) hits.set(ip, active);
      else hits.delete(ip);
    }
  }, windowMs).unref();

  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const active = (hits.get(ip) || []).filter((t) => t > cutoff);
    if (active.length >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
    }
    active.push(now);
    hits.set(ip, active);
    next();
  };
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '3mb' }));

  const inspectLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });
  const buildLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 10 });

  app.get('/api/health', async (_req, res) => {
    const toolchain = await builder.checkToolchain();
    res.json({
      ok: true,
      authEnabled: false,
      historyEnabled: false,
      ...toolchain
    });
  });

  app.post('/api/inspect', inspectLimiter, async (req, res) => {
    try {
      const result = await inspectWebsite(req.body?.url);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message || 'Invalid URL' });
    }
  });

  app.post('/api/build', buildLimiter, async (req, res) => {
    try {
      const parsed = normalizeUrl(req.body?.url);
      const rawName = String(req.body?.appName || '').trim();
      const appName = (rawName || deriveAppNameFromUrl(parsed)).slice(0, 32);

      const hasRemoteParam = typeof req.body?.remoteNavigation === 'boolean';
      const remoteNavigation = hasRemoteParam
        ? req.body.remoteNavigation
        : req.body?.enableMouseCursor !== true;
      const enableMouseCursor =
        typeof req.body?.enableMouseCursor === 'boolean'
          ? req.body.enableMouseCursor
          : !remoteNavigation;

      let resolvedIconDataUrl = req.body?.iconDataUrl || null;
      if (!resolvedIconDataUrl) {
        const inspected = await inspectWebsite(parsed.toString()).catch(() => null);
        if (inspected?.iconDataUrl) {
          resolvedIconDataUrl = inspected.iconDataUrl;
        }
      }

      const record = await builder.buildApk({
        url: parsed.toString(),
        appName,
        iconDataUrl: resolvedIconDataUrl,
        enableMouseCursor,
        remoteNavigation,
        desktopMode: req.body?.desktopMode !== false,
        blockAds: req.body?.blockAds !== false
      });

      const baseUrl = `${req.protocol}://${req.get('host')}`;
      res.json({
        code: record.code,
        appName: record.appName,
        url: record.url,
        packageId: record.packageId,
        filename: record.filename,
        sizeBytes: record.sizeBytes,
        expiresAt: record.expiresAt,
        downloadPath: `/d/${record.code}`,
        downloadUrl: `${baseUrl}/d/${record.code}`
      });
    } catch (err) {
      const status = err.statusCode || 400;
      res.status(status).json({
        error: err.message || 'Failed to build APK',
        toolchain: err.toolchain
      });
    }
  });

  app.get('/api/builds/:code', (req, res) => {
    const record = builder.getBuild(req.params.code);
    if (!record) {
      return res.status(404).json({ error: 'Build not found or expired.' });
    }
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    res.json({
      code: record.code,
      appName: record.appName,
      url: record.url,
      packageId: record.packageId,
      filename: record.filename,
      sizeBytes: record.sizeBytes,
      expiresAt: record.expiresAt,
      downloadUrl: `${baseUrl}/d/${record.code}`
    });
  });

  app.get('/d/:code', (req, res) => {
    const record = builder.getBuild(req.params.code);
    if (!record) {
      return res.status(404).send('This Site2TV APK link has expired or does not exist.');
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.download(record.filePath, record.filename);
  });

  app.use(express.static(WEB_DIR));

  app.get('*', (_req, res) => {
    res.sendFile(path.join(WEB_DIR, 'index.html'));
  });

  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await builder.init();
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`Site2TV server running on http://localhost:${PORT}`);
  });
}
