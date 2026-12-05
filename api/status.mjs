import { findRunByBuildId, getGitHubConfig, githubRequest } from './_lib/github.mjs';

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

    return res.status(200).json({
      status: 'completed',
      conclusion: 'success',
      code,
      runId: code,
      filename: `${artifact.name}.apk`,
      packageId: `GitHub Action Run #${code}`,
      sizeBytes: artifact.size_in_bytes || 700_000,
      downloadPath: `/d/${code}`,
      downloadUrl: `${baseUrl}/d/${code}`
    });
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Failed to check build status.' });
  }
}
