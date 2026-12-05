import { getGitHubConfig, githubRequest } from './_lib/github.mjs';

export default async function handler(_req, res) {
  const cfg = getGitHubConfig();
  if (!cfg.token) {
    return res.status(200).json({
      ok: true,
      mode: 'github-actions',
      ready: false,
      missing: ['GITHUB_TOKEN']
    });
  }

  try {
    const wfRes = await githubRequest(
      `/repos/${cfg.owner}/${cfg.repo}/actions/workflows/${encodeURIComponent(cfg.workflowFile)}`,
      { token: cfg.token }
    );
    if (!wfRes.ok) {
      return res.status(200).json({
        ok: true,
        mode: 'github-actions',
        ready: false,
        missing: [`workflow ${cfg.workflowFile} (HTTP ${wfRes.status})`]
      });
    }
    return res.status(200).json({
      ok: true,
      mode: 'github-actions',
      ready: true
    });
  } catch {
    return res.status(200).json({
      ok: true,
      mode: 'github-actions',
      ready: false,
      missing: ['GitHub API unreachable']
    });
  }
}
