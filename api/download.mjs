import { extractApkFromArtifactZip, getGitHubConfig, githubRequest } from './_lib/github.mjs';

export default async function handler(req, res) {
  const cfg = getGitHubConfig();
  if (!cfg.token) {
    return res.status(503).send('GITHUB_TOKEN is not configured.');
  }

  const runId = String(req.query?.run_id || req.query?.code || '').trim();
  if (!/^\d+$/.test(runId)) {
    return res.status(400).send('Invalid build code.');
  }

  try {
    const artRes = await githubRequest(
      `/repos/${cfg.owner}/${cfg.repo}/actions/runs/${encodeURIComponent(runId)}/artifacts`,
      { token: cfg.token }
    );
    if (!artRes.ok) {
      return res.status(404).send('Build not found.');
    }
    const artData = await artRes.json();
    const artifact = (artData.artifacts || []).find((a) => !a.expired) || null;
    if (!artifact) {
      return res.status(404).send('This Site2TV APK link has expired or does not exist.');
    }

    const dlRes = await githubRequest(
      `/repos/${cfg.owner}/${cfg.repo}/actions/artifacts/${artifact.id}/zip`,
      { token: cfg.token }
    );
    if (!dlRes.ok) {
      return res.status(502).send(`Failed to download build artifact (HTTP ${dlRes.status}).`);
    }

    const zipBuffer = Buffer.from(await dlRes.arrayBuffer());
    const apk = extractApkFromArtifactZip(zipBuffer);

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${apk.filename}"`);
    res.setHeader('Content-Length', String(apk.buffer.length));
    return res.status(200).send(apk.buffer);
  } catch (err) {
    return res.status(500).send(err.message || 'Failed to extract APK.');
  }
}
