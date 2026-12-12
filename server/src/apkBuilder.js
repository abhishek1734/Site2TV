import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { extractLargestPngFromIco } from './urlInspector.js';

const execFileAsync = promisify(execFile);

sharp.cache(false);
sharp.concurrency(1);

const ICON_SIZES = [
  { folder: 'mipmap-mdpi', size: 48 },
  { folder: 'mipmap-hdpi', size: 72 },
  { folder: 'mipmap-xhdpi', size: 96 },
  { folder: 'mipmap-xxhdpi', size: 144 },
  { folder: 'mipmap-xxxhdpi', size: 192 }
];

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, "\\'");
}

function escapeSvg(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function generatePackageId(appName) {
  const slug = String(appName || 'app')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18);
  const safeSlug = /^[a-z]/.test(slug) ? slug : `s_${slug || 'web'}`;
  const suffix = crypto.randomBytes(3).toString('hex');
  return `com.site2tv.app.${safeSlug}_${suffix}`;
}

export function sanitizeFilename(appName) {
  const base = String(appName || 'Site2TV')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'Site2TV'}-tv.apk`;
}

async function commandExists(cmd, testArgs = ['--version']) {
  try {
    await execFileAsync(cmd, testArgs, { timeout: 5000 });
    return true;
  } catch (err) {
    // Some tools (like keytool/zipalign) return non-zero exit code on --help but still exist
    return err?.code !== 'ENOENT';
  }
}

export class ApkBuilder {
  constructor(options) {
    this.templateApkPath = options.templateApkPath;
    this.workDir = options.workDir;
    this.buildsDir = path.join(this.workDir, 'builds');
    this.decodedDir = path.join(this.workDir, 'decoded-template');
    this.decodedMetaPath = path.join(this.workDir, 'decoded-meta.json');
    this.keystorePath = options.keystorePath || path.join(this.workDir, 'site2tv-release.jks');
    this.keystorePass = options.keystorePass || 'site2tv-change-me';
    this.keyAlias = options.keyAlias || 'site2tv';
    this.ttlMs = (options.ttlMinutes || 60) * 60 * 1000;
    this.builds = new Map();
    this.decodeLock = null;
    this.buildQueue = Promise.resolve();
  }

  async init() {
    await fs.mkdir(this.buildsDir, { recursive: true });
    setInterval(() => {
      this.cleanupExpired().catch(() => {});
    }, 5 * 60 * 1000).unref();
  }

  async checkToolchain() {
    const [hasApktool, hasZipalign, hasApksigner, hasKeytool, templateStat] = await Promise.all([
      commandExists('apktool', ['--version']),
      commandExists('zipalign', ['-h']),
      commandExists('apksigner', ['--version']),
      commandExists('keytool', ['-help']),
      fs.stat(this.templateApkPath).catch(() => null)
    ]);

    const hasTemplate = Boolean(templateStat?.isFile());
    return {
      ready: hasApktool && hasZipalign && hasApksigner && hasKeytool && hasTemplate,
      tools: {
        apktool: hasApktool,
        zipalign: hasZipalign,
        apksigner: hasApksigner,
        keytool: hasKeytool
      },
      hasTemplate,
      templateApkPath: this.templateApkPath
    };
  }

  async ensureKeystore() {
    const exists = await fs
      .access(this.keystorePath)
      .then(() => true)
      .catch(() => false);
    if (exists) return;

    await fs.mkdir(path.dirname(this.keystorePath), { recursive: true });
    await execFileAsync('keytool', [
      '-genkeypair',
      '-v',
      '-keystore',
      this.keystorePath,
      '-storepass',
      this.keystorePass,
      '-alias',
      this.keyAlias,
      '-keypass',
      this.keystorePass,
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-dname',
      'CN=Site2TV, OU=Web, O=Site2TV, L=Unknown, S=Unknown, C=US'
    ]);
  }

  async ensureDecodedTemplate() {
    if (this.decodeLock) {
      await this.decodeLock;
      return;
    }
    this.decodeLock = (async () => {
      const stat = await fs.stat(this.templateApkPath);
      const signature = `${stat.size}:${stat.mtimeMs}`;
      const existingMeta = await fs
        .readFile(this.decodedMetaPath, 'utf8')
        .then((raw) => JSON.parse(raw))
        .catch(() => null);

      const dirExists = await fs
        .access(this.decodedDir)
        .then(() => true)
        .catch(() => false);

      if (dirExists && existingMeta?.signature === signature) {
        return;
      }

      await fs.rm(this.decodedDir, { recursive: true, force: true });
      await execFileAsync('apktool', ['d', '-f', '-s', this.templateApkPath, '-o', this.decodedDir], {
        timeout: 60_000
      });
      await fs.writeFile(this.decodedMetaPath, JSON.stringify({ signature }), 'utf8');
    })();

    try {
      await this.decodeLock;
    } finally {
      this.decodeLock = null;
    }
  }

  async createMonogramPng(appName, size) {
    const letter = escapeSvg((appName.trim()[0] || 'T').toUpperCase());
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <defs>
          <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#1d4ed8"/>
            <stop offset="100%" stop-color="#0f172a"/>
          </linearGradient>
        </defs>
        <rect width="${size}" height="${size}" rx="${Math.round(size * 0.22)}" fill="url(#bg)"/>
        <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle"
              font-family="sans-serif" font-weight="700" font-size="${Math.round(size * 0.52)}"
              fill="#f8fafc">${letter}</text>
      </svg>`;
    return sharp(Buffer.from(svg)).png().toBuffer();
  }

  async decodeIconBuffer(iconDataUrl, appName) {
    if (iconDataUrl && typeof iconDataUrl === 'string' && iconDataUrl.startsWith('data:image/')) {
      const commaIdx = iconDataUrl.indexOf(',');
      if (commaIdx !== -1) {
        try {
          const b64 = iconDataUrl.slice(commaIdx + 1);
          const rawBuf = Buffer.from(b64, 'base64');
          if (rawBuf.length > 0 && rawBuf.length <= 2 * 1024 * 1024) {
            const imgBuf = extractLargestPngFromIco(rawBuf) || rawBuf;
            return await sharp(imgBuf)
              .resize(192, 192, { fit: 'contain', background: { r: 15, g: 23, b: 42, alpha: 1 } })
              .png()
              .toBuffer();
          }
        } catch {
          // Fall back to monogram icon if format (e.g. legacy .ico) isn't supported
        }
      }
    }
    return this.createMonogramPng(appName, 192);
  }

  async renderIconsAndBanner(resDir, appName, iconDataUrl) {
    const baseIconBuf = await this.decodeIconBuffer(iconDataUrl, appName);

    await Promise.all(
      ICON_SIZES.map(async ({ folder, size }) => {
        const dir = path.join(resDir, folder);
        await fs.mkdir(dir, { recursive: true });
        await sharp(baseIconBuf).resize(size, size).png().toFile(path.join(dir, 'ic_launcher.png'));
      })
    );

    const iconForBanner = await sharp(baseIconBuf).resize(84, 84).png().toBuffer();
    const safeTitle = escapeSvg(appName.slice(0, 22));
    const bannerSvg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">
        <defs>
          <linearGradient id="tvbg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#0f172a"/>
            <stop offset="60%" stop-color="#1e293b"/>
            <stop offset="100%" stop-color="#1d4ed8"/>
          </linearGradient>
        </defs>
        <rect width="320" height="180" fill="url(#tvbg)"/>
        <rect x="24" y="42" width="96" height="96" rx="20" fill="#0b1220" fill-opacity="0.65"/>
        <text x="136" y="88" font-family="sans-serif" font-weight="700" font-size="22" fill="#f8fafc">${safeTitle}</text>
        <text x="136" y="114" font-family="sans-serif" font-weight="500" font-size="13" fill="#93c5fd">Web App for TV</text>
      </svg>`;

    const bannerDir = path.join(resDir, 'drawable-xhdpi');
    await fs.mkdir(bannerDir, { recursive: true });
    await sharp(Buffer.from(bannerSvg))
      .composite([{ input: iconForBanner, left: 30, top: 48 }])
      .png()
      .toFile(path.join(bannerDir, 'tv_banner.png'));
  }

  allocateShortCode() {
    for (let i = 0; i < 20; i++) {
      const code = String(crypto.randomInt(10000, 100000));
      if (!this.builds.has(code)) return code;
    }
    return crypto.randomBytes(3).toString('hex');
  }

  async buildApk(params) {
    const run = this.buildQueue.then(() => this.runBuildJob(params));
    this.buildQueue = run.catch(() => {});
    return run;
  }

  async runBuildJob({
    url,
    appName,
    iconDataUrl,
    enableMouseCursor = false,
    remoteNavigation = !enableMouseCursor,
    desktopMode = true,
    blockAds = true,
    debug = false
  }) {
    const status = await this.checkToolchain();
    if (!status.ready) {
      const missing = [];
      if (!status.hasTemplate) missing.push(`template APK at ${this.templateApkPath}`);
      for (const [tool, ok] of Object.entries(status.tools)) {
        if (!ok) missing.push(tool);
      }
      const err = new Error(`APK build toolchain is incomplete. Missing: ${missing.join(', ')}`);
      err.statusCode = 503;
      err.toolchain = status;
      throw err;
    }

    // Run sequentially to keep peak memory low on 512 MB containers
    await this.ensureKeystore();
    await this.ensureDecodedTemplate();

    const code = this.allocateShortCode();
    const jobDir = path.join(this.workDir, `job-${code}-${Date.now()}`);
    const packageId = generatePackageId(appName);
    const filename = sanitizeFilename(appName);
    const unsignedApk = path.join(jobDir, 'unsigned.apk');
    const alignedApk = path.join(jobDir, 'aligned.apk');
    const finalApk = path.join(this.buildsDir, `${code}.apk`);

    try {
      await fs.cp(this.decodedDir, jobDir, { recursive: true });

      // 1. Patch runtime config
      const configPath = path.join(jobDir, 'assets', 'site2tv.json');
      await fs.mkdir(path.dirname(configPath), { recursive: true });
      await fs.writeFile(
        configPath,
        JSON.stringify(
          {
            url,
            appName,
            enableMouseCursor: Boolean(enableMouseCursor),
            remoteNavigation: Boolean(remoteNavigation),
            desktopMode: Boolean(desktopMode),
            blockAds: blockAds !== false,
            debug: Boolean(debug),
            customUserAgent: ''
          },
          null,
          2
        ),
        'utf8'
      );

      // 2. Patch AndroidManifest.xml with unique package ID and explicit Activity class name
      const manifestPath = path.join(jobDir, 'AndroidManifest.xml');
      let manifest = await fs.readFile(manifestPath, 'utf8');
      manifest = manifest.replace(/package="[^"]+"/, `package="${packageId}"`);
      manifest = manifest.replace(
        /android:name="\.MainActivity"/g,
        'android:name="com.site2tv.template.MainActivity"'
      );
      await fs.writeFile(manifestPath, manifest, 'utf8');

      // 3. Patch strings.xml app_name
      const stringsPath = path.join(jobDir, 'res', 'values', 'strings.xml');
      let stringsXml = await fs.readFile(stringsPath, 'utf8');
      stringsXml = stringsXml.replace(
        /<string name="app_name">[\s\S]*?<\/string>/,
        `<string name="app_name">${escapeXml(appName)}</string>`
      );
      await fs.writeFile(stringsPath, stringsXml, 'utf8');

      // 4. Patch icons and TV banner
      await this.renderIconsAndBanner(path.join(jobDir, 'res'), appName, iconDataUrl);

      // 5. Rebuild, zipalign, and sign
      await execFileAsync('apktool', ['b', '-j', '1', jobDir, '-o', unsignedApk], { timeout: 90_000 });
      await execFileAsync('zipalign', ['-p', '-f', '4', unsignedApk, alignedApk], { timeout: 30_000 });
      await execFileAsync(
        'apksigner',
        [
          '-JXmx96m',
          '-JXX:ActiveProcessorCount=1',
          '-JXX:+UseSerialGC',
          '-JXX:TieredStopAtLevel=1',
          'sign',
          '--ks',
          this.keystorePath,
          '--ks-pass',
          `pass:${this.keystorePass}`,
          '--ks-key-alias',
          this.keyAlias,
          '--key-pass',
          `pass:${this.keystorePass}`,
          '--out',
          finalApk,
          alignedApk
        ],
        { timeout: 30_000 }
      );

      const stat = await fs.stat(finalApk);
      const record = {
        code,
        appName,
        url,
        packageId,
        filename,
        sizeBytes: stat.size,
        filePath: finalApk,
        createdAt: Date.now(),
        expiresAt: Date.now() + this.ttlMs
      };
      this.builds.set(code, record);
      return record;
    } finally {
      await fs.rm(jobDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  getBuild(code) {
    const record = this.builds.get(String(code || '').trim());
    if (!record) return null;
    if (Date.now() > record.expiresAt) {
      this.deleteBuild(record.code).catch(() => {});
      return null;
    }
    return record;
  }

  async deleteBuild(code) {
    const record = this.builds.get(code);
    this.builds.delete(code);
    if (record?.filePath) {
      await fs.rm(record.filePath, { force: true }).catch(() => {});
    }
  }

  async cleanupExpired() {
    const now = Date.now();
    for (const [code, record] of this.builds.entries()) {
      if (now > record.expiresAt) {
        await this.deleteBuild(code);
      }
    }
  }
}
