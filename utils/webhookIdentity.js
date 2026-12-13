/**
 * K45: which GitHub credential a webhook redeploy clones with.
 *
 * Before K45 a webhook redeploy needed the owner's Hub login session (1 day),
 * because the clone used the OAuth token stored with that session. Pushes made
 * more than a day after the last login were skipped. Now, in order:
 *
 *   1. DEPLOY_GITHUB_TOKEN — a fine-grained PAT with Contents: read-only, if it
 *      belongs to the project's owner and can see the repository.
 *   2. The owner's newest unexpired session token (the old way).
 *   3. No token at all, if the repository is public.
 *
 * Problems with the deploy token are returned as `warnings` (the redeploy can
 * still go ahead with 2 or 3). When nothing works, `cause` says why:
 *   no_session             — no unexpired Hub session for the owner
 *   session_token_rejected — GitHub refused the stored session token (revoked app access)
 *   github_unreachable     — GitHub API did not answer properly (network, 5xx, rate limit)
 */
const axios = require('axios');

const API = 'https://api.github.com';

/** GET on the GitHub API; resolves for every HTTP status, rejects only on network errors. */
async function defaultGithubGet(path, token) {
    const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const resp = await axios.get(`${API}${path}`, { headers, timeout: 10000, validateStatus: () => true });
    return { status: resp.status, data: resp.data };
}

const enc = encodeURIComponent;

/**
 * @param {object} deps
 * @param {(githubUserId: string) => Promise<string|null>} deps.getSessionToken newest unexpired session token
 * @param {string} [deps.deployToken] DEPLOY_GITHUB_TOKEN
 * @param {(path: string, token: string|null) => Promise<{status: number, data: any}>} [deps.githubGet]
 * @param {Console} [deps.log]
 */
function createWebhookIdentityResolver({ getSessionToken, deployToken = '', githubGet = defaultGithubGet, log = console }) {
    async function get(path, token) {
        try {
            return await githubGet(path, token);
        } catch (err) {
            return { status: 0, data: null, error: err && (err.code || err.message) };
        }
    }

    /** @returns {Promise<{ok: true, identity: object, warnings: string[]} | {ok: false, cause: string, warnings: string[]}>} */
    async function resolve(deployment) {
        const ownerId = String(deployment.github_user_id);
        const repo = deployment.repository_name;
        const warnings = [];
        let ownerLogin = null;

        // 1. Deploy token (read-only PAT).
        if (deployToken) {
            const me = await get('/user', deployToken);
            if (me.status === 200 && me.data && String(me.data.id) === ownerId) {
                ownerLogin = me.data.login;
                const r = await get(`/repos/${enc(ownerLogin)}/${enc(repo)}`, deployToken);
                if (r.status === 200) {
                    return { ok: true, warnings, identity: { id: ownerId, username: ownerLogin, github_access_token: deployToken, source: 'deploy_token' } };
                }
                // A fine-grained token without access to a repo gets 404; anything else
                // (network, 5xx, rate limit) is GitHub trouble, not a token problem.
                warnings.push(r.status === 404 ? 'deploy_token_no_access' : 'deploy_token_unreachable');
            } else if (me.status === 200) {
                warnings.push('deploy_token_other_user');
            } else if (me.status === 401) {
                warnings.push('deploy_token_rejected');
            } else {
                warnings.push('deploy_token_unreachable');
            }
            log.warn(`[webhook] DEPLOY_GITHUB_TOKEN not used for ${deployment.project_name}: ${warnings[warnings.length - 1]}`);
        }

        // 2. The owner's Hub session token (before K45 the only way).
        let cause;
        const sessionToken = await getSessionToken(ownerId);
        if (!sessionToken) {
            cause = 'no_session';
        } else {
            const me = await get('/user', sessionToken);
            if (me.status === 200 && me.data && me.data.login) {
                return { ok: true, warnings, identity: { id: ownerId, username: me.data.login, github_access_token: sessionToken, source: 'session' } };
            }
            cause = me.status === 401 ? 'session_token_rejected' : 'github_unreachable';
        }

        // 3. Public repository: clone without a token.
        if (!ownerLogin) {
            const u = await get(`/user/${enc(ownerId)}`, null);
            if (u.status === 200 && u.data && u.data.login) ownerLogin = u.data.login;
        }
        if (ownerLogin) {
            const r = await get(`/repos/${enc(ownerLogin)}/${enc(repo)}`, null);
            if (r.status === 200 && r.data && r.data.private === false) {
                return { ok: true, warnings, identity: { id: ownerId, username: ownerLogin, github_access_token: '', source: 'public' } };
            }
        }
        return { ok: false, cause, warnings };
    }

    return { resolve };
}

module.exports = { createWebhookIdentityResolver, defaultGithubGet };
