import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ApkBuilder, generatePackageId, sanitizeFilename } from '../src/apkBuilder.js';
import { createApp } from '../src/index.js';
import {
  collectIconCandidates,
  deriveAppNameFromUrl,
  extractLargestPngFromIco,
  isExplicitLocalTarget,
  isPrivateOrLocalIp,
  normalizeUrl
} from '../src/urlInspector.js';
import buildHandler from '../../api/build.mjs';
import { extractApkFromArtifactZip } from '../../api/_lib/github.mjs';
import { buildServiceHeaders, extractBearerToken, getSupabaseConfig } from '../../api/_lib/supabase.mjs';

test('normalizeUrl prepends https and rejects invalid schemes', () => {
  assert.equal(normalizeUrl('example.com').toString(), 'https://example.com/');
  assert.equal(normalizeUrl('localhost:3000').toString(), 'https://localhost:3000/');
  assert.equal(normalizeUrl('http://192.168.1.50:8096').toString(), 'http://192.168.1.50:8096/');
  assert.throws(() => normalizeUrl(''), /enter a website URL/i);
  assert.throws(() => normalizeUrl('ftp://example.com'), /http:\/\/ and https:\/\//i);
  assert.throws(() => normalizeUrl('javascript:alert(1)'), /http:\/\/ and https:\/\//i);
});

test('isPrivateOrLocalIp identifies local and private addresses', () => {
  assert.equal(isPrivateOrLocalIp('127.0.0.1'), true);
  assert.equal(isPrivateOrLocalIp('192.168.1.10'), true);
  assert.equal(isPrivateOrLocalIp('10.0.0.5'), true);
  assert.equal(isPrivateOrLocalIp('169.254.169.254'), true);
  assert.equal(isPrivateOrLocalIp('::1'), true);
  assert.equal(isPrivateOrLocalIp('8.8.8.8'), false);
});

test('deriveAppNameFromUrl extracts readable name', () => {
  assert.equal(deriveAppNameFromUrl(new URL('https://www.youtube.com/watch?v=1')), 'Youtube');
  assert.equal(deriveAppNameFromUrl(new URL('http://192.168.1.50:8096')), '192');
});

test('generatePackageId produces valid Android package names', () => {
  const pkg1 = generatePackageId('99 News TV!');
  const pkg2 = generatePackageId('My Cool Site');
  assert.match(pkg1, /^com\.site2tv\.app\.[a-z][a-z0-9_]*_[0-9a-f]{6}$/);
  assert.match(pkg2, /^com\.site2tv\.app\.[a-z][a-z0-9_]*_[0-9a-f]{6}$/);
  assert.notEqual(pkg1, pkg2);
});

test('sanitizeFilename produces safe APK filename', () => {
  assert.equal(sanitizeFilename('My Cool / Site?'), 'My-Cool-Site-tv.apk');
  assert.equal(sanitizeFilename('***'), 'Site2TV-tv.apk');
});

test('ApkBuilder renders launcher icons and 320x180 TV banner', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'site2tv-test-'));
  try {
    const builder = new ApkBuilder({
      templateApkPath: path.join(tmpDir, 'missing.apk'),
      workDir: tmpDir
    });
    const resDir = path.join(tmpDir, 'res');
    await builder.renderIconsAndBanner(resDir, 'Test TV', null);

    const bannerStat = await fs.stat(path.join(resDir, 'drawable-xhdpi', 'tv_banner.png'));
    const iconStat = await fs.stat(path.join(resDir, 'mipmap-xxxhdpi', 'ic_launcher.png'));
    assert.ok(bannerStat.size > 500);
    assert.ok(iconStat.size > 200);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Express API serves web UI, health, and inspect endpoints', async () => {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const homeRes = await fetch(base);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /Site2TV/);

    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(typeof health.ready, 'boolean');

    const inspectRes = await fetch(`${base}/api/inspect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://192.168.1.50:8096' })
    });
    assert.equal(inspectRes.status, 200);
    const inspected = await inspectRes.json();
    assert.equal(inspected.url, 'http://192.168.1.50:8096/');
    assert.equal(inspected.isLocalNetwork, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('extractApkFromArtifactZip extracts stored .apk entry', () => {
  const nameBuf = Buffer.from('Test-tv.apk', 'utf8');
  const payload = Buffer.from('PK\x03\x04apk-data');

  // Minimal stored ZIP (LFH + CDH + EOCD)
  const lfh = Buffer.alloc(30 + nameBuf.length);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt32LE(payload.length, 18);
  lfh.writeUInt32LE(payload.length, 22);
  lfh.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(lfh, 30);

  const cdh = Buffer.alloc(46 + nameBuf.length);
  cdh.writeUInt32LE(0x02014b50, 0);
  cdh.writeUInt16LE(20, 4);
  cdh.writeUInt16LE(20, 6);
  cdh.writeUInt32LE(payload.length, 20);
  cdh.writeUInt32LE(payload.length, 24);
  cdh.writeUInt16LE(nameBuf.length, 28);
  nameBuf.copy(cdh, 46);

  const cdOffset = lfh.length + payload.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdh.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  const zipBuf = Buffer.concat([lfh, payload, cdh, eocd]);
  const extracted = extractApkFromArtifactZip(zipBuf);
  assert.equal(extracted.filename, 'Test-tv.apk');
  assert.deepEqual(extracted.buffer, payload);
});

test('extractBearerToken, buildServiceHeaders, and getSupabaseConfig handle keys cleanly', () => {
  assert.equal(extractBearerToken({ headers: { authorization: 'Bearer abc123' } }), 'abc123');
  assert.equal(extractBearerToken({ headers: {} }), '');
  const sbHeaders = buildServiceHeaders('sb_secret_test123');
  assert.equal(sbHeaders.apikey, 'sb_secret_test123');
  assert.equal(sbHeaders.Authorization, undefined);
  const jwtHeaders = buildServiceHeaders('eyJhbGciOiJIUzI1NiJ9.test.sig');
  assert.equal(jwtHeaders.Authorization, 'Bearer eyJhbGciOiJIUzI1NiJ9.test.sig');
  const cfg = getSupabaseConfig();
  assert.equal(typeof cfg.authEnabled, 'boolean');
  assert.equal(typeof cfg.storageReady, 'boolean');
});

test('AdBlocker hosts asset and UI default blockAds toggle are valid', async () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(testDir, '../..');
  const hostsPath = path.join(repoRoot, 'android-template/app/src/main/assets/adblock-hosts.txt');
  const hostsRaw = await fs.readFile(hostsPath, 'utf8');
  const lines = hostsRaw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  assert.ok(lines.length > 50000, `expected >50000 blocked hosts, got ${lines.length}`);
  assert.ok(lines.includes('doubleclick.net'));
  assert.ok(lines.includes('imasdk.googleapis.com'));
  assert.ok(lines.includes('popads.net'));
  assert.ok(lines.includes('adsterra.com'));
  assert.ok(!lines.includes('youtube.com'));

  const html = await fs.readFile(path.join(repoRoot, 'web/index.html'), 'utf8');
  assert.match(html, /id="adblockToggle"[^>]*checked/);
  assert.match(html, /id="remoteNavToggle"[^>]*checked/);

  const site2tvJson = JSON.parse(
    await fs.readFile(path.join(repoRoot, 'android-template/app/src/main/assets/site2tv.json'), 'utf8')
  );
  assert.equal(site2tvJson.remoteNavigation, true);
  assert.equal(site2tvJson.enableMouseCursor, false);
  assert.equal(site2tvJson.blockAds, true);
  assert.equal(site2tvJson.debug, false);

  const profiles = JSON.parse(
    await fs.readFile(path.join(repoRoot, 'android-template/app/src/main/assets/site-profiles.json'), 'utf8')
  );
  assert.equal(profiles['youtube.com']?.disableEngine, true);
});

function buildTestIco(entries) {
  const header = Buffer.alloc(6 + entries.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  for (let i = 0; i < entries.length; i += 1) {
    const { width, height, data } = entries[i];
    const base = 6 + i * 16;
    header[base] = width >= 256 ? 0 : width;
    header[base + 1] = height >= 256 ? 0 : height;
    header[base + 2] = 0;
    header[base + 3] = 0;
    header.writeUInt16LE(1, base + 4);
    header.writeUInt16LE(32, base + 6);
    header.writeUInt32LE(data.length, base + 8);
    header.writeUInt32LE(offset, base + 12);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries.map((e) => e.data)]);
}

test('extractLargestPngFromIco extracts embedded PNG payload and ignores non-ICO data', async () => {
  const png64 = await sharp({
    create: { width: 64, height: 64, channels: 4, background: { r: 220, g: 38, b: 38, alpha: 1 } }
  })
    .png()
    .toBuffer();
  const png128 = await sharp({
    create: { width: 128, height: 128, channels: 4, background: { r: 16, g: 185, b: 129, alpha: 1 } }
  })
    .png()
    .toBuffer();

  const ico = buildTestIco([
    { width: 16, height: 16, data: Buffer.from([0x28, 0x00, 0x00, 0x00, 1, 2, 3, 4]) },
    { width: 64, height: 64, data: png64 },
    { width: 128, height: 128, data: png128 }
  ]);

  const extracted = extractLargestPngFromIco(ico);
  assert.ok(extracted, 'expected PNG buffer to be extracted from ICO');
  assert.equal(Buffer.compare(extracted, png128), 0);
  assert.equal(extractLargestPngFromIco(png64), null);
});

test('collectIconCandidates prioritizes high-res icons and appends origin/external fallbacks', () => {
  const html = `
    <html>
      <head>
        <link href="/favicon-16.png" rel="icon" sizes="16x16">
        <link rel="icon" sizes="192x192" href="assets/logo-192.png">
        <link rel="apple-touch-icon" href="/apple-icon.png">
      </head>
    </html>
  `;
  const candidates = collectIconCandidates(html, 'https://stream.example.org/watch/1');
  assert.equal(candidates[0], 'https://stream.example.org/watch/assets/logo-192.png');
  assert.equal(candidates[1], 'https://stream.example.org/apple-icon.png');
  assert.equal(candidates[2], 'https://stream.example.org/favicon-16.png');
  assert.ok(candidates.includes('https://stream.example.org/favicon.ico'));
  assert.ok(
    candidates.some((u) => u.startsWith('https://www.google.com/s2/favicons?domain=stream.example.org'))
  );
  assert.ok(candidates.includes('https://icon.horse/icon/stream.example.org'));
  assert.ok(
    candidates.includes('https://icons.duckduckgo.com/ip3/stream.example.org.ico')
  );
});

test('collectIconCandidates prefers explicit desktop PNG/SVG favicon over unsized apple-touch-icon and supports inline SVG', () => {
  const html = `
    <html>
      <head>
        <link rel="apple-touch-icon" href="/apple.png">
        <link rel="icon" type="image/png" href="/desktop-tab.png">
      </head>
    </html>
  `;
  const candidates = collectIconCandidates(html, 'https://desktop-first.example.com/');
  assert.equal(candidates[0], 'https://desktop-first.example.com/desktop-tab.png');
  assert.equal(candidates[1], 'https://desktop-first.example.com/apple.png');

  const inlineHtml = '<link rel="icon" href="data:image/svg+xml,%3Csvg%3E%3C/svg%3E">';
  const inlineCandidates = collectIconCandidates(inlineHtml, 'https://inline.example.com/');
  assert.equal(inlineCandidates[0], 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E');

  assert.equal(isExplicitLocalTarget('localhost'), true);
  assert.equal(isExplicitLocalTarget('192.168.1.50'), true);
  assert.equal(isExplicitLocalTarget('aniwatchtv.to'), false);
});

test('ApkBuilder decodes ICO-wrapped PNG into ic_launcher.png and tv_banner.png without monogram fallback', async () => {
  const redPng = await sharp({
    create: { width: 96, height: 96, channels: 4, background: { r: 239, g: 68, b: 68, alpha: 1 } }
  })
    .png()
    .toBuffer();
  const icoBuf = buildTestIco([{ width: 96, height: 96, data: redPng }]);
  const icoDataUrl = `data:image/x-icon;base64,${icoBuf.toString('base64')}`;

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'site2tv-ico-test-'));
  try {
    const builder = new ApkBuilder({ workDir: tmpDir });
    const decoded = await builder.decodeIconBuffer(icoDataUrl, 'TestApp');
    const monogram = await builder.createMonogramPng('TestApp', 192);
    assert.notEqual(Buffer.compare(decoded, monogram), 0);

    const centerPixel = await sharp(decoded).extract({ left: 90, top: 90, width: 1, height: 1 }).raw().toBuffer();
    assert.ok(centerPixel[0] > 200 && centerPixel[1] < 100, 'expected red center pixel from decoded ICO');

    const resDir = path.join(tmpDir, 'res');
    await builder.renderIconsAndBanner(resDir, 'TestApp', icoDataUrl);
    const launcherStat = await fs.stat(path.join(resDir, 'mipmap-xxxhdpi', 'ic_launcher.png'));
    const bannerStat = await fs.stat(path.join(resDir, 'drawable-xhdpi', 'tv_banner.png'));
    assert.ok(launcherStat.size > 100);
    assert.ok(bannerStat.size > 1000);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('api/build keeps enable_mouse_cursor false when remoteNavigation is false (mobile app mode)', async () => {
  const prevEnv = {
    GITHUB_TOKEN: process.env.GITHUB_TOKEN,
    GITHUB_OWNER: process.env.GITHUB_OWNER,
    GITHUB_REPO: process.env.GITHUB_REPO
  };
  process.env.GITHUB_TOKEN = 'test-token';
  process.env.GITHUB_OWNER = 'test-owner';
  process.env.GITHUB_REPO = 'test-repo';

  const capturedBodies = [];
  const fetchMock = mock.method(globalThis, 'fetch', async (_url, init = {}) => {
    if (init.method === 'POST' && init.body) {
      capturedBodies.push(JSON.parse(init.body));
      return new Response(null, { status: 204 });
    }
    return new Response(JSON.stringify({ workflow_runs: [{ id: 12345, name: 'Build' }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  });

  const makeRes = () => {
    const res = { statusCode: 200, payload: null };
    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
    res.json = (data) => {
      res.payload = data;
      return res;
    };
    return res;
  };

  try {
    const resMobile = makeRes();
    await buildHandler(
      {
        method: 'POST',
        body: {
          url: 'http://192.168.1.50:8096',
          appName: 'MobileTest',
          remoteNavigation: false,
          enableMouseCursor: false,
          desktopMode: false,
          blockAds: true
        }
      },
      resMobile
    );
    assert.equal(resMobile.statusCode, 202);
    assert.equal(capturedBodies[0].inputs.remote_navigation, 'false');
    assert.equal(capturedBodies[0].inputs.enable_mouse_cursor, 'false');
    assert.equal(capturedBodies[0].inputs.desktop_mode, 'false');

    const resOmittedMouse = makeRes();
    await buildHandler(
      {
        method: 'POST',
        body: {
          url: 'http://192.168.1.50:8096',
          remoteNavigation: false
        }
      },
      resOmittedMouse
    );
    assert.equal(resOmittedMouse.statusCode, 202);
    assert.equal(capturedBodies[1].inputs.remote_navigation, 'false');
    assert.equal(capturedBodies[1].inputs.enable_mouse_cursor, 'false');
  } finally {
    fetchMock.mock.restore();
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
