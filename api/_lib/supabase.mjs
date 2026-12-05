export function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = (process.env.SUPABASE_APK_BUCKET || 'apks').trim();

  return {
    url,
    anonKey,
    serviceRoleKey,
    bucket,
    authEnabled: Boolean(url && anonKey),
    storageReady: Boolean(url && anonKey && serviceRoleKey)
  };
}

function encodeStoragePath(storagePath) {
  return storagePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function buildServiceHeaders(serviceRoleKey, extra = {}) {
  const key = String(serviceRoleKey || '').trim();
  const headers = {
    apikey: key,
    'User-Agent': 'Site2TV-Server/1.0',
    ...extra
  };
  // New sb_secret_/sb_publishable_ keys are not JWTs and must not be sent as Bearer tokens
  if (key && !key.startsWith('sb_secret_') && !key.startsWith('sb_publishable_')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export function extractBearerToken(req) {
  const header = String(req.headers?.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export async function getUserFromRequest(req) {
  const cfg = getSupabaseConfig();
  const token = extractBearerToken(req);
  if (!cfg.authEnabled || !token) return null;

  const res = await fetch(`${cfg.url}/auth/v1/user`, {
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${token}`
    }
  });
  if (!res.ok) return null;
  const user = await res.json().catch(() => null);
  return user?.id ? user : null;
}

export async function findExistingBuild(userId, runId) {
  const cfg = getSupabaseConfig();
  if (!cfg.storageReady) return null;

  const params = new URLSearchParams({
    user_id: `eq.${userId}`,
    run_id: `eq.${String(runId)}`,
    select: 'id,run_id,app_name,url,filename,size_bytes,storage_path,created_at'
  });
  const res = await fetch(`${cfg.url}/rest/v1/apk_builds?${params.toString()}`, {
    headers: buildServiceHeaders(cfg.serviceRoleKey)
  });
  if (!res.ok) return null;
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

export async function saveApkBuild({
  userId,
  runId,
  appName,
  url,
  filename,
  sizeBytes,
  apkBuffer,
  enableMouseCursor,
  desktopMode
}) {
  const cfg = getSupabaseConfig();
  if (!cfg.storageReady) return null;

  const existing = await findExistingBuild(userId, runId);
  if (existing) return existing;

  const safeFile = String(filename || 'Site2TV-tv.apk').replace(/[^a-zA-Z0-9._-]/g, '-');
  const storagePath = `${userId}/${runId}-${safeFile}`;

  const uploadRes = await fetch(
    `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodeStoragePath(storagePath)}`,
    {
      method: 'POST',
      headers: buildServiceHeaders(cfg.serviceRoleKey, {
        'Content-Type': 'application/vnd.android.package-archive',
        'x-upsert': 'true'
      }),
      body: apkBuffer
    }
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    throw new Error(`Supabase Storage upload failed (HTTP ${uploadRes.status}): ${errText.slice(0, 140)}`);
  }

  const insertRes = await fetch(`${cfg.url}/rest/v1/apk_builds`, {
    method: 'POST',
    headers: buildServiceHeaders(cfg.serviceRoleKey, {
      'Content-Type': 'application/json',
      Prefer: 'return=representation,resolution=ignore-duplicates'
    }),
    body: JSON.stringify({
      user_id: userId,
      run_id: String(runId),
      app_name: String(appName || 'Site2TV').slice(0, 40),
      url: String(url || ''),
      filename: safeFile,
      size_bytes: Number(sizeBytes || apkBuffer.length),
      storage_path: storagePath,
      enable_mouse_cursor: Boolean(enableMouseCursor),
      desktop_mode: Boolean(desktopMode)
    })
  });

  if (!insertRes.ok) {
    const errText = await insertRes.text().catch(() => '');
    throw new Error(`Supabase history insert failed (HTTP ${insertRes.status}): ${errText.slice(0, 140)}`);
  }

  const rows = await insertRes.json().catch(() => []);
  return Array.isArray(rows) && rows.length ? rows[0] : { storage_path: storagePath };
}

export async function createSignedDownloadUrls(paths, expiresIn = 3600) {
  const cfg = getSupabaseConfig();
  if (!cfg.storageReady || !paths.length) return new Map();

  const res = await fetch(`${cfg.url}/storage/v1/object/sign/${encodeURIComponent(cfg.bucket)}`, {
    method: 'POST',
    headers: buildServiceHeaders(cfg.serviceRoleKey, {
      'Content-Type': 'application/json'
    }),
    body: JSON.stringify({ expiresIn, paths })
  });

  const map = new Map();
  if (!res.ok) return map;
  const items = await res.json().catch(() => []);
  if (!Array.isArray(items)) return map;

  for (const item of items) {
    if (item?.path && item?.signedURL) {
      const fullUrl = item.signedURL.startsWith('http')
        ? item.signedURL
        : `${cfg.url}/storage/v1${item.signedURL.startsWith('/') ? '' : '/'}${item.signedURL}`;
      map.set(item.path, fullUrl);
    }
  }
  return map;
}

export async function listUserApkBuilds(userId, userToken = '') {
  const cfg = getSupabaseConfig();
  if (!cfg.storageReady) {
    throw new Error('Supabase storage is not configured.');
  }

  const params = new URLSearchParams({
    user_id: `eq.${userId}`,
    order: 'created_at.desc',
    limit: '50',
    select: 'id,run_id,app_name,url,filename,size_bytes,storage_path,enable_mouse_cursor,desktop_mode,created_at'
  });

  let res = await fetch(`${cfg.url}/rest/v1/apk_builds?${params.toString()}`, {
    headers: buildServiceHeaders(cfg.serviceRoleKey)
  });

  // Fallback to authenticated user's own JWT (governed by RLS) if service key fails
  if (!res.ok && (res.status === 401 || res.status === 403) && userToken && cfg.anonKey) {
    res = await fetch(`${cfg.url}/rest/v1/apk_builds?${params.toString()}`, {
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${userToken}`
      }
    });
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Failed to load build history (HTTP ${res.status})${detail ? `: ${detail.slice(0, 140)}` : '.'}`);
  }

  const rows = await res.json();
  const paths = rows.map((r) => r.storage_path).filter(Boolean);
  const signedMap = await createSignedDownloadUrls(paths, 3600);

  return rows.map((r) => ({
    id: r.id,
    runId: r.run_id,
    appName: r.app_name,
    url: r.url,
    filename: r.filename,
    sizeBytes: Number(r.size_bytes || 0),
    enableMouseCursor: Boolean(r.enable_mouse_cursor),
    desktopMode: Boolean(r.desktop_mode),
    createdAt: r.created_at,
    downloadUrl: signedMap.get(r.storage_path) || null
  }));
}

export async function deleteUserApkBuild(userId, buildId) {
  const cfg = getSupabaseConfig();
  if (!cfg.storageReady) {
    throw new Error('Supabase storage is not configured.');
  }

  const lookupParams = new URLSearchParams({
    id: `eq.${buildId}`,
    user_id: `eq.${userId}`,
    select: 'id,storage_path'
  });
  const lookupRes = await fetch(`${cfg.url}/rest/v1/apk_builds?${lookupParams.toString()}`, {
    headers: buildServiceHeaders(cfg.serviceRoleKey)
  });
  if (!lookupRes.ok) {
    throw new Error(`Failed to find build record (HTTP ${lookupRes.status}).`);
  }
  const rows = await lookupRes.json().catch(() => []);
  if (!rows.length) return false;

  const storagePath = rows[0].storage_path;
  if (storagePath) {
    await fetch(
      `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodeStoragePath(storagePath)}`,
      {
        method: 'DELETE',
        headers: buildServiceHeaders(cfg.serviceRoleKey)
      }
    ).catch(() => {});
  }

  const delParams = new URLSearchParams({
    id: `eq.${buildId}`,
    user_id: `eq.${userId}`
  });
  const delRes = await fetch(`${cfg.url}/rest/v1/apk_builds?${delParams.toString()}`, {
    method: 'DELETE',
    headers: buildServiceHeaders(cfg.serviceRoleKey)
  });
  return delRes.ok;
}
