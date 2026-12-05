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

async function assertPublicHost(hostname) {
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return false;
  }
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

function extractIconHref(html) {
  const patterns = [
    /<link[^>]*rel=["'][^"']*apple-touch-icon[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>/i,
    /<link[^>]*href=["']([^"']+)["'][^>]*rel=["'][^"']*apple-touch-icon[^"']*["'][^>]*>/i,
    /<link[^>]*rel=["'][^"']*icon[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>/i,
    /<link[^>]*href=["']([^"']+)["'][^>]*rel=["'][^"']*icon[^"']*["'][^>]*>/i
  ];
  for (const pattern of patterns) {
    const m = html.match(pattern);
    if (m?.[1]) return m[1].trim();
  }
  return '/favicon.ico';
}

async function fetchAsDataUrl(targetUrl, timeoutMs = 4500, maxBytes = 1024 * 1024) {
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
        'User-Agent': 'Mozilla/5.0 (compatible; Site2TV/1.0)'
      }
    });
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > maxBytes) return null;
    return `data:${contentType};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function inspectWebsite(rawUrl) {
  const parsed = normalizeUrl(rawUrl);
  const fallbackName = deriveAppNameFromUrl(parsed);

  // Skip server-side fetch for local/private network addresses (still allowed for APK build)
  const isPublic = await assertPublicHost(parsed.hostname);
  if (!isPublic) {
    return {
      url: parsed.toString(),
      appName: fallbackName,
      iconDataUrl: null,
      isLocalNetwork: true
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml'
      }
    });

    const finalUrl = res.url ? new URL(res.url) : parsed;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('text/html')) {
      return {
        url: finalUrl.toString(),
        appName: fallbackName,
        iconDataUrl: await fetchAsDataUrl(new URL('/favicon.ico', finalUrl).toString()),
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
    const iconHref = extractIconHref(html);
    let iconDataUrl = null;
    try {
      const resolvedIcon = new URL(iconHref, finalUrl).toString();
      iconDataUrl = await fetchAsDataUrl(resolvedIcon);
      if (!iconDataUrl && iconHref !== '/favicon.ico') {
        iconDataUrl = await fetchAsDataUrl(new URL('/favicon.ico', finalUrl).toString());
      }
    } catch {
      iconDataUrl = null;
    }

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
      iconDataUrl: null,
      isLocalNetwork: false
    };
  } finally {
    clearTimeout(timer);
  }
}
