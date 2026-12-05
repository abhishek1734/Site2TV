import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ApkBuilder, generatePackageId, sanitizeFilename } from '../src/apkBuilder.js';
import { createApp } from '../src/index.js';
import { deriveAppNameFromUrl, isPrivateOrLocalIp, normalizeUrl } from '../src/urlInspector.js';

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
