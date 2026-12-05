import {
  extractApkFromArtifactZip,
  findRunByBuildId,
  getGitHubConfig,
  githubRequest
} from './_lib/github.mjs';
import {
  findExistingBuild,
  getSupabaseConfig,
  getUserFromRequest,
  saveApkBuild
} from './_lib/supabase.mjs';

export default async function handler(req, res) {
  const cfg = getGitHubConfig();
  if (!cfg.token) {
    return res.status(503).json({ error: 'GITHUB_TOKEN is not configured.' });
  }

  let runId = String(req.query?.run_id || '').trim();
  const buildId = String(req.query?.build_id || '').trim();

  if (!runId && !buildId) {
    return res.status(400).json({ error: 'Missing run_id or build_id.' });
  }

  try {
    let run = null;
    if (runId) {
      const runRes = await githubRequest(`/repos/${cfg.owner}/${cfg.repo}/actions/runs/${encodeURIComponent(runId)}`, {
        token: cfg.token
      });
      if (runRes.ok) {
        run = await runRes.json();
      }
    } else if (buildId) {
      run = await findRunByBuildId(cfg, buildId);
      if (run) runId = String(run.id);
    }

    if (!run) {
      return res.status(200).json({
        status: 'queued',
        buildId,
        runId: runId || null
      });
    }

    if (run.status !== 'completed') {
      return res.status(200).json({
        status: run.status,
        buildId,
        runId: String(run.id)
      });
    }

    if (run.conclusion !== 'success') {
      return res.status(200).json({
        status: 'completed',
        conclusion: run.conclusion || 'failure',
        runId: String(run.id),
        error: `Build finished with status: ${run.conclusion || 'failure'}`
      });
    }

    const artRes = await githubRequest(
      `/repos/${cfg.owner}/${cfg.repo}/actions/runs/${encodeURIComponent(run.id)}/artifacts`,
      { token: cfg.token }
    );
    const artData = artRes.ok ? await artRes.json() : { artifacts: [] };
    const artifact = (artData.artifacts || []).find((a) => !a.expired) || null;
    if (!artifact) {
      return res.status(200).json({
        status: 'completed',
        conclusion: 'failure',
        runId: String(run.id),
        error: 'APK artifact not found or expired.'
      });
    }

    const proto = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const baseUrl = `${proto}://${host}`;
    const code = String(run.id);

    let savedToHistory = false;
    let finalFilename = `${artifact.name}.apk`;
    let finalSizeBytes = artifact.size_in_bytes || 700_000;

    // Persist permanently to user's Supabase history if logged in
    const sb = getSupabaseConfig();
    if (sb.storageReady) {
      const user = await getUserFromRequest(req);
      if (user) {
        try {
          const existing = await findExistingBuild(user.id, code);
          if (existing) {
            savedToHistory = true;
            finalFilename = existing.filename || finalFilename;
            finalSizeBytes = Number(existing.size_bytes || finalSizeBytes);
          } else {
            const dlRes = await githubRequest(
              `/repos/${cfg.owner}/${cfg.repo}/actions/artifacts/${artifact.id}/zip`,
              { token: cfg.token }
            );
            if (dlRes.ok) {
              const zipBuffer = Buffer.from(await dlRes.arrayBuffer());
              const apk = extractApkFromArtifactZip(zipBuffer);
              finalFilename = apk.filename;
              finalSizeBytes = apk.buffer.length;
              await saveApkBuild({
                userId: user.id,
                runId: code,
                appName: String(req.query?.app_name || 'Site2TV').slice(0, 40),
                url: String(req.query?.url || ''),
                filename: apk.filename,
                sizeBytes: apk.buffer.length,
                apkBuffer: apk.buffer,
                enableMouseCursor: req.query?.mouse !== 'false',
                desktopMode: req.query?.desktop !== 'false'
              });
              savedToHistory = true;
            }
          }
        } catch {
          // Do not fail the APK build response if optional history archiving fails
        }
      }
    }

    return res.status(200).json({
      status: 'completed',
      conclusion: 'success',
      code,
      runId: code,
      filename: finalFilename,
      packageId: `GitHub Action Run #${code}`,
      sizeBytes: finalSizeBytes,
      downloadPath: `/d/${code}`,
      downloadUrl: `${baseUrl}/d/${code}`,
      savedToHistory
    });
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Failed to check build status.' });
  }
}
