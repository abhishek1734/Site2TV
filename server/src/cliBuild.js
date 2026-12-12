import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApkBuilder } from './apkBuilder.js';
import { deriveAppNameFromUrl, inspectWebsite, normalizeUrl } from './urlInspector.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

async function main() {
  const rawUrl = process.env.BUILD_URL || '';
  const parsed = normalizeUrl(rawUrl);
  const rawName = String(process.env.BUILD_APP_NAME || '').trim();
  const appName = (rawName || deriveAppNameFromUrl(parsed)).slice(0, 32);

  const iconB64 = String(process.env.BUILD_ICON_B64 || '').trim();
  let iconDataUrl = iconB64
    ? iconB64.startsWith('data:image/')
      ? iconB64
      : `data:image/png;base64,${iconB64}`
    : null;

  if (!iconDataUrl) {
    const inspected = await inspectWebsite(parsed.toString()).catch(() => null);
    if (inspected?.iconDataUrl) {
      iconDataUrl = inspected.iconDataUrl;
    }
  }

  const enableMouseCursor = process.env.BUILD_MOUSE === 'true';
  const remoteNavigation =
    process.env.BUILD_REMOTE_NAV !== undefined
      ? process.env.BUILD_REMOTE_NAV !== 'false'
      : !enableMouseCursor;
  const desktopMode = process.env.BUILD_DESKTOP !== 'false';
  const blockAds = process.env.BUILD_BLOCK_ADS !== 'false';
  const outDir = path.resolve(process.env.BUILD_OUT_DIR || path.join(ROOT_DIR, 'dist'));

  const builder = new ApkBuilder({
    templateApkPath: process.env.TEMPLATE_APK_PATH || path.join(ROOT_DIR, 'template', 'template.apk'),
    workDir: process.env.WORK_DIR || path.join(ROOT_DIR, 'work'),
    keystorePath: process.env.KEYSTORE_PATH || '',
    keystorePass: process.env.KEYSTORE_PASS || 'site2tv-change-me',
    keyAlias: process.env.KEY_ALIAS || 'site2tv'
  });

  await builder.init();
  const record = await builder.buildApk({
    url: parsed.toString(),
    appName,
    iconDataUrl,
    enableMouseCursor,
    remoteNavigation,
    desktopMode,
    blockAds
  });

  await fs.mkdir(outDir, { recursive: true });
  const destPath = path.join(outDir, record.filename);
  await fs.copyFile(record.filePath, destPath);

  console.log(
    JSON.stringify({
      appName: record.appName,
      url: record.url,
      packageId: record.packageId,
      filename: record.filename,
      sizeBytes: record.sizeBytes,
      outputPath: destPath
    })
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
