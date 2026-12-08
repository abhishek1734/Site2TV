import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ApkBuilder, generatePackageId, sanitizeFilename } from '../src/apkBuilder.js';
import { createApp } from '../src/index.js';
import { deriveAppNameFromUrl, isPrivateOrLocalIp, normalizeUrl } from '../src/urlInspector.js';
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
