import crypto from 'node:crypto';
import { findRunByBuildId, getGitHubConfig, githubRequest } from './_lib/github.mjs';
import { deriveAppNameFromUrl, inspectWebsite, normalizeUrl } from './_lib/urlInspector.mjs';

function extractBase64Icon(iconDataUrl) {
  if (!iconDataUrl || typeof iconDataUrl !== 'string') return '';
  const commaIdx = iconDataUrl.indexOf(',');
  const raw = commaIdx !== -1 ? iconDataUrl.slice(commaIdx + 1).trim() : iconDataUrl.trim();
  // Keep workflow_dispatch inputs well under GitHub's 65 KB total payload cap
  if (!raw || raw.length > 44_000) return '';
  return raw;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const cfg = getGitHubConfig();
  if (!cfg.token) {
    return res.status(503).json({
      error: 'GitHub Actions builder is not configured yet. Add GITHUB_TOKEN in Vercel Environment Variables.'
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const parsed = normalizeUrl(body.url);
    const rawName = String(body.appName || '').trim();
    const appName = (rawName || deriveAppNameFromUrl(parsed)).slice(0, 32);
    const buildId = `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;

    const remoteNavigation =
      typeof body.remoteNavigation === 'boolean'
        ? body.remoteNavigation
        : body.enableMouseCursor !== true;
    const enableMouseCursor =
      typeof body.enableMouseCursor === 'boolean'
        ? body.enableMouseCursor
        : !remoteNavigation;

    let resolvedIconB64 = extractBase64Icon(body.iconDataUrl);
    if (!resolvedIconB64) {
      const inspected = await inspectWebsite(parsed.toString()).catch(() => null);
      if (inspected?.iconDataUrl) {
        resolvedIconB64 = extractBase64Icon(inspected.iconDataUrl);
      }
    }

    const dispatchRes = await githubRequest(
      `/repos/${cfg.owner}/${cfg.repo}/actions/workflows/${encodeURIComponent(cfg.workflowFile)}/dispatches`,
      {
        token: cfg.token,
        method: 'POST',
        body: {
          ref: cfg.ref,
          inputs: {
            build_id: buildId,
            url: parsed.toString(),
            app_name: appName,
            icon_b64: resolvedIconB64,
            enable_mouse_cursor: String(enableMouseCursor),
            remote_navigation: String(remoteNavigation),
            desktop_mode: String(body.desktopMode !== false),
            block_ads: String(body.blockAds !== false)
          }
        }
      }
    );

    if (!dispatchRes.ok) {
      const errText = await dispatchRes.text().catch(() => '');
      return res.status(502).json({
        error: `GitHub Actions trigger failed (HTTP ${dispatchRes.status}). ${errText.slice(0, 160)}`
      });
    }

    // Give GitHub ~1.2s to register the run, then look up its run_id
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const run = await findRunByBuildId(cfg, buildId);

    return res.status(202).json({
      status: 'queued',
      buildId,
      runId: run ? String(run.id) : null,
      appName,
      url: parsed.toString()
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to trigger APK build' });
  }
}
