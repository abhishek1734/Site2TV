import { getGitHubConfig, githubRequest } from './_lib/github.mjs';
import { getSupabaseConfig } from './_lib/supabase.mjs';

export default async function handler(_req, res) {
  const cfg = getGitHubConfig();
  const sb = getSupabaseConfig();
  const authPayload = {
    authEnabled: sb.authEnabled,
    historyEnabled: sb.storageReady,
    supabaseUrl: sb.authEnabled ? sb.url : null,
    supabaseAnonKey: sb.authEnabled ? sb.anonKey : null
  };

  if (!cfg.token) {
    return res.status(200).json({
      ok: true,
      mode: 'github-actions',
      ready: false,
      missing: ['GITHUB_TOKEN'],
      ...authPayload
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
        missing: [`workflow ${cfg.workflowFile} (HTTP ${wfRes.status})`],
        ...authPayload
      });
    }
    return res.status(200).json({
      ok: true,
      mode: 'github-actions',
      ready: true,
      ...authPayload
    });
  } catch {
    return res.status(200).json({
      ok: true,
      mode: 'github-actions',
      ready: false,
      missing: ['GitHub API unreachable'],
      ...authPayload
    });
  }
}
