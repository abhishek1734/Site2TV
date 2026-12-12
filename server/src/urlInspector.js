import dns from 'node:dns/promises';
import net from 'node:net';

const PRIVATE_IPV4_RANGES = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^192\.168\./,
  /^0\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./
];

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

export function isPrivateOrLocalIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    return PRIVATE_IPV4_RANGES.some((re) => re.test(ip));
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80:') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:192.168.')
    );
  }
  return true;
}

export function isExplicitLocalTarget(hostname) {
  const lower = String(hostname || '').toLowerCase();
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (net.isIP(lower)) {
    return isPrivateOrLocalIp(lower);
  }
  return false;
}

export function normalizeUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    throw new Error('Please enter a website URL.');
  }
  if (/^(javascript|data|vbscript|mailto|tel|about|file):/i.test(trimmed)) {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  const hasProtocol = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
  const withScheme = hasProtocol ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Invalid website URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (!parsed.hostname) {
    throw new Error('URL must include a valid hostname.');
  }
  return parsed;
}

export function deriveAppNameFromUrl(parsedUrl) {
  const host = parsedUrl.hostname.replace(/^www\./i, '');
  const primary = host.split('.')[0] || host;
  if (!primary) return 'Web TV App';
  return primary.charAt(0).toUpperCase() + primary.slice(1);
}

/**
 * Extracts the largest embedded PNG image from an ICO container buffer so
 * raster pipelines (such as sharp) can resize legacy .ico files cleanly.
 */
export function extractLargestPngFromIco(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return null;
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;

  const count = Math.min(buf.readUInt16LE(4), 64);
  if (count <= 0 || buf.length < 6 + count * 16) return null;

  let best = null;
  let bestScore = -1;

  for (let i = 0; i < count; i++) {
    const entryOffset = 6 + i * 16;
    const width = buf[entryOffset] || 256;
    const height = buf[entryOffset + 1] || 256;
    const bytesInRes = buf.readUInt32LE(entryOffset + 8);
    const imageOffset = buf.readUInt32LE(entryOffset + 12);

    if (
      imageOffset < 6 + count * 16 ||
      bytesInRes < 8 ||
      imageOffset + bytesInRes > buf.length
    ) {
      continue;
    }

    if (buf.subarray(imageOffset, imageOffset + 8).equals(PNG_MAGIC)) {
      const score = width * height * 1000 + bytesInRes;
      if (score > bestScore) {
        bestScore = score;
        best = buf.subarray(imageOffset, imageOffset + bytesInRes);
      }
    }
  }

  return best;
}

function detectImageMime(buf, declaredContentType = '') {
  if (!buf?.length) return '';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_MAGIC)) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  const headStr = buf.subarray(0, Math.min(buf.length, 64)).toString('utf8').trimStart();
  if (/^GIF8[79]a/.test(headStr)) return 'image/gif';
  if (buf.length >= 4 && buf.readUInt16LE(0) === 0 && buf.readUInt16LE(2) === 1) return 'image/x-icon';
  if (/^(<\?xml[\s\S]*?)?<svg[\s>]/i.test(headStr)) return 'image/svg+xml';

  const cleanDeclared = declaredContentType.split(';')[0].trim().toLowerCase();
  if (cleanDeclared.startsWith('image/')) return cleanDeclared;
  return '';
}

async function assertPublicHost(hostname) {
  if (isExplicitLocalTarget(hostname)) return false;
  if (net.isIP(hostname)) {
    return !isPrivateOrLocalIp(hostname);
  }
  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records.length) return false;
    return records.every((r) => !isPrivateOrLocalIp(r.address));
  } catch {
    return false;
  }
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .trim();
}

function extractMetaTag(html, attrName, attrVal) {
  const re = new RegExp(
    `<meta[^>]*${attrName}=["']${attrVal}["'][^>]*content=["']([^"']+)["'][^>]*>|<meta[^>]*content=["']([^"']+)["'][^>]*${attrName}=["']${attrVal}["'][^>]*>`,
    'i'
  );
  const match = html.match(re);
  return match ? decodeHtmlEntities(match[1] || match[2] || '') : '';
}

function parseAttr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  return decodeHtmlEntities((m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim());
}

function parseMaxIconSize(sizesAttr) {
  if (!sizesAttr) return 0;
  if (/\bany\b/i.test(sizesAttr)) return 192;
  let best = 0;
  for (const token of sizesAttr.split(/\s+/)) {
    const m = token.match(/^(\d+)x(\d+)$/i);
    if (m) {
      best = Math.max(best, Math.min(Number(m[1]), Number(m[2])));
    }
  }
  return best;
}

function extractManifestUrl(html, baseUrl) {
  if (!html) return '';
  const base = baseUrl instanceof URL ? baseUrl : new URL(baseUrl);
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const rel = parseAttr(tag, 'rel').toLowerCase();
    if (!rel.split(/\s+/).includes('manifest')) continue;
    const href = parseAttr(tag, 'href');
    if (!href || href.startsWith('data:')) continue;
    try {
      return new URL(href, base).toString();
    } catch {
      return '';
    }
  }
  return '';
}

async function fetchManifestIconCandidates(manifestUrl) {
  if (!manifestUrl) return [];
  let parsed;
  try {
    parsed = new URL(manifestUrl);
  } catch {
    return [];
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return [];
  if (!(await assertPublicHost(parsed.hostname))) return [];

  try {
    const res = await fetch(parsed.toString(), {
      signal: AbortSignal.timeout(1800),
      redirect: 'follow',
      headers: {
        'User-Agent': DESKTOP_USER_AGENT,
        Accept: 'application/manifest+json,application/json,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });
    if (!res.ok) return [];
    const text = (await res.text()).slice(0, 128_000);
    const json = JSON.parse(text);
    const icons = Array.isArray(json?.icons) ? json.icons : [];
    const candidates = [];
    for (const item of icons) {
      const src = typeof item?.src === 'string' ? item.src.trim() : '';
      if (!src || src.startsWith('data:')) continue;
      try {
        const resolved = new URL(src, parsed).toString();
        const sizeScore = parseMaxIconSize(String(item?.sizes || ''));
        const isSvg = /\.svg(?:$|[?#])/i.test(resolved) || /svg/i.test(String(item?.type || ''));
        const isPng = /\.png(?:$|[?#])/i.test(resolved) || /png/i.test(String(item?.type || ''));
        candidates.push({
          url: resolved,
          score: 210 + sizeScore + (isPng ? 15 : isSvg ? 10 : 0)
        });
      } catch {
        // ignore invalid manifest icon src
      }
    }
    return candidates;
  } catch {
    return [];
  }
}

export function buildFallbackResolverUrls(baseUrl) {
  const base = baseUrl instanceof URL ? baseUrl : new URL(baseUrl);
  const host = encodeURIComponent(base.hostname);
  const originUrl = encodeURIComponent(base.origin);
  return [
    `https://www.google.com/s2/favicons?domain=${host}&sz=128`,
    `https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=${originUrl}&size=128`,
    `https://unavatar.io/${host}?fallback=false`,
    `https://icon.horse/icon/${host}`,
    `https://icons.duckduckgo.com/ip3/${host}.ico`
  ];
}

/**
 * Extracts and ranks desktop website icon URLs from HTML <link> tags alongside
 * optional manifest icons, origin root files, and public favicon fallback resolvers.
 */
export function collectIconCandidates(html, baseUrl, extraScoredIcons = []) {
  const scored = Array.isArray(extraScoredIcons) ? [...extraScoredIcons] : [];
  const base = baseUrl instanceof URL ? baseUrl : new URL(baseUrl);

  if (html) {
    const linkTags = html.match(/<link\b[^>]*>/gi) || [];
    for (const tag of linkTags) {
      const rel = parseAttr(tag, 'rel').toLowerCase();
      if (!rel || rel.includes('mask-icon')) continue;

      const isApple = rel.includes('apple-touch-icon');
      const isIcon = rel.split(/\s+/).includes('icon') || rel.includes('shortcut icon');
      if (!isApple && !isIcon) continue;

      const href = parseAttr(tag, 'href');
      if (!href) continue;
      if (href.startsWith('data:')) {
        if (href.startsWith('data:image/')) {
          scored.push({ url: href, score: 255 });
        }
        continue;
      }

      try {
        const resolved = new URL(href, base).toString();
        const typeAttr = parseAttr(tag, 'type').toLowerCase();
        const sizeScore = parseMaxIconSize(parseAttr(tag, 'sizes'));
        const isSvg = /\.svg(?:$|[?#])/i.test(resolved) || typeAttr.includes('svg');
        const isIco = /\.ico(?:$|[?#])/i.test(resolved) || typeAttr.includes('icon');
        const isPng = /\.png(?:$|[?#])/i.test(resolved) || typeAttr.includes('png');

        let baseScore;
        if (isApple) {
          baseScore = 220;
        } else if (sizeScore >= 48 || ((isPng || isSvg) && sizeScore === 0)) {
          // Prioritize clear desktop tab favicons before apple-touch-icon when not tiny 16x16
          baseScore = 260;
        } else {
          baseScore = 140;
        }

        const formatBonus = isPng ? 15 : isSvg ? 10 : isIco ? -10 : 5;
        scored.push({ url: resolved, score: baseScore + sizeScore + formatBonus });
      } catch {
        // ignore malformed hrefs
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);

  const seen = new Set();
  const ordered = [];
  const pushUnique = (u) => {
    if (!u || seen.has(u)) return;
    seen.add(u);
    ordered.push(u);
  };

  for (const item of scored.slice(0, 6)) {
    pushUnique(item.url);
  }
  pushUnique(new URL('/favicon.png', base).toString());
  pushUnique(new URL('/apple-touch-icon.png', base).toString());
  pushUnique(new URL('/favicon.ico', base).toString());

  for (const resolverUrl of buildFallbackResolverUrls(base)) {
    pushUnique(resolverUrl);
  }

  return ordered;
}

function normalizeInlineDataImage(dataUrl, maxBytes = 1024 * 1024) {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const meta = dataUrl.slice(0, commaIdx).toLowerCase();
  const payload = dataUrl.slice(commaIdx + 1);
  if (meta.includes(';base64')) {
    const buf = Buffer.from(payload, 'base64');
    if (buf.length < 50 || buf.length > maxBytes) return null;
    if (meta.startsWith('data:image/x-icon') || meta.startsWith('data:image/vnd.microsoft.icon')) {
      const embeddedPng = extractLargestPngFromIco(buf);
      if (embeddedPng) {
        return `data:image/png;base64,${embeddedPng.toString('base64')}`;
      }
    }
    return dataUrl;
  }
  if (meta.startsWith('data:image/svg+xml')) {
    try {
      const decoded = decodeURIComponent(payload);
      const buf = Buffer.from(decoded, 'utf8');
      if (buf.length < 20 || buf.length > maxBytes) return null;
      return `data:image/svg+xml;base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }
  return null;
}

async function fetchAsDataUrl(targetUrl, timeoutMs = 2400, maxBytes = 1024 * 1024) {
  if (targetUrl.startsWith('data:')) {
    return normalizeInlineDataImage(targetUrl, maxBytes);
  }

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (!(await assertPublicHost(parsed.hostname))) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': DESKTOP_USER_AGENT,
        Accept: 'image/png,image/webp,image/jpeg,image/svg+xml,image/*,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });
    if (!res.ok) return null;

    const declaredType = (res.headers.get('content-type') || '').toLowerCase();
    if (declaredType.includes('text/html')) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 80 || buf.length > maxBytes) return null;

    const mime = detectImageMime(buf, declaredType);
    if (!mime) return null;

    if (mime === 'image/x-icon' || mime === 'image/vnd.microsoft.icon') {
      const embeddedPng = extractLargestPngFromIco(buf);
      if (embeddedPng) {
        return `data:image/png;base64,${embeddedPng.toString('base64')}`;
      }
    }

    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFirstValidIcon(urls, batchSize = 3, timeoutMs = 2400) {
  for (let i = 0; i < urls.length; i += batchSize) {
    const batch = urls.slice(i, i + batchSize);
    const results = await Promise.all(batch.map((candidateUrl) => fetchAsDataUrl(candidateUrl, timeoutMs)));
    const hit = results.find(Boolean);
    if (hit) return hit;
  }
  return null;
}

export async function inspectWebsite(rawUrl) {
  const parsed = normalizeUrl(rawUrl);
  const fallbackName = deriveAppNameFromUrl(parsed);

  // Skip server-side fetch only for explicit local/private targets (still allowed for APK build)
  if (isExplicitLocalTarget(parsed.hostname)) {
    return {
      url: parsed.toString(),
      appName: fallbackName,
      iconDataUrl: null,
      isLocalNetwork: true
    };
  }

  const canConnectOrigin = await assertPublicHost(parsed.hostname);
  if (!canConnectOrigin) {
    // Public domain may be blocked/sinkholed by local DNS; still query external favicon resolvers
    return {
      url: parsed.toString(),
      appName: fallbackName,
      iconDataUrl: await fetchFirstValidIcon(buildFallbackResolverUrls(parsed), 5, 2800),
      isLocalNetwork: false
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': DESKTOP_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });

    const finalUrl = res.url ? new URL(res.url) : parsed;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('text/html')) {
      return {
        url: finalUrl.toString(),
        appName: fallbackName,
        iconDataUrl: await fetchFirstValidIcon(collectIconCandidates('', finalUrl)),
        isLocalNetwork: false
      };
    }

    const html = (await res.text()).slice(0, 250_000);
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const rawTitle = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ')) : '';
    const siteName =
      extractMetaTag(html, 'property', 'og:site_name') ||
      extractMetaTag(html, 'name', 'application-name') ||
      rawTitle;

    const cleanName = (siteName || fallbackName).slice(0, 32).trim() || fallbackName;
    const manifestUrl = extractManifestUrl(html, finalUrl);
    const manifestIcons = manifestUrl ? await fetchManifestIconCandidates(manifestUrl) : [];
    const candidates = collectIconCandidates(html, finalUrl, manifestIcons);
    const iconDataUrl = await fetchFirstValidIcon(candidates);

    return {
      url: finalUrl.toString(),
      appName: cleanName,
      iconDataUrl,
      isLocalNetwork: false
    };
  } catch {
    return {
      url: parsed.toString(),
      appName: fallbackName,
      iconDataUrl: await fetchFirstValidIcon(collectIconCandidates('', parsed)),
      isLocalNetwork: false
    };
  } finally {
    clearTimeout(timer);
  }
}
